// Chat-to-track: type or say "kopi 18rb, gojek 25rb pakai gopay", or snap a
// receipt. The AI turns it into drafts the user can fix before saving.
// Offline, the same parser runs on the phone so typing still works.
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, Mic, MicOff, SendHorizontal, Sparkles, Trash2 } from 'lucide-react'
import { MAX_NOTE_LENGTH } from '@shared/constants'
import { parseQuickEntry } from '@shared/domain/quick-entry'
import { formatRupiah } from '@shared/domain/money'
import { ApiError, api } from '@/lib/api'
import { useApp } from '@/lib/app-context'
import { enqueue, isNetworkError } from '@/lib/outbox'
import { useOnline } from '@/lib/pwa'
import type { BootstrapData, CreateTxResult, ParseResult, QuickDraft } from '@/lib/types'
import { AmountInput } from '@/components/ui/amount-input'
import { Button, Input, Select, Spinner } from '@/components/ui/primitives'

type Draft = QuickDraft & { key: string }

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult:
    ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
  start: () => void
  stop: () => void
}

function getSpeechCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Shrink a photo to a JPEG data URI (max 1280px) so it stays small on the wire. */
async function photoToDataUri(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.72)
}

let keySeq = 0
const withKey = (d: QuickDraft): Draft => ({ ...d, key: `d${++keySeq}` })

const EXAMPLES = ['kopi 18rb, parkir 5rb', 'gaji 7,5jt masuk BCA', 'kemarin makan 35rb pakai gopay']

export function QuickComposer({ data }: { data: BootstrapData }) {
  const { pushToast } = useApp()
  const queryClient = useQueryClient()
  const online = useOnline()
  const [text, setText] = useState('')
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [source, setSource] = useState<'ai' | 'rules' | null>(null)
  const [busy, setBusy] = useState<'parse' | 'receipt' | 'save' | null>(null)
  const [listening, setListening] = useState(false)
  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const speechSupported = typeof window !== 'undefined' && getSpeechCtor() !== null

  useEffect(() => () => recRef.current?.stop(), [])

  const activeWallets = data.wallets.filter((w) => !w.isArchived)
  const defaultWallet = activeWallets[0]?.id ?? null
  const fallbackCategory = (kind: 'income' | 'expense') =>
    data.categories.find((c) => c.kind === kind && c.name.toLowerCase() === 'lainnya')?.id ?? null

  function localContext() {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
    return {
      today,
      categories: data.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
      wallets: activeWallets.map((w) => ({ id: w.id, name: w.name, kind: w.kind })),
    }
  }

  function showDrafts(result: ParseResult) {
    if (result.drafts.length === 0) {
      pushToast('info', 'Belum ketemu nominalnya. Coba tulis seperti "kopi 18rb".')
      return
    }
    setDrafts(
      result.drafts.map((d) =>
        withKey({
          ...d,
          walletId: d.walletId ?? defaultWallet,
          categoryId: d.categoryId ?? fallbackCategory(d.type),
        }),
      ),
    )
    setSource(result.source)
  }

  async function parse() {
    const input = text.trim()
    if (!input) return
    setBusy('parse')
    try {
      if (!navigator.onLine) throw new TypeError('offline')
      showDrafts(await api.post<ParseResult>('/ai/parse', { text: input }))
    } catch (err) {
      if (isNetworkError(err)) showDrafts({ drafts: parseQuickEntry(input, localContext()), source: 'rules' })
      else pushToast('error', err instanceof ApiError ? err.message : 'Gagal membaca, coba lagi.')
    } finally {
      setBusy(null)
    }
  }

  async function readReceipt(file: File) {
    setBusy('receipt')
    try {
      const image = await photoToDataUri(file)
      const res = await api.post<ParseResult>('/ai/receipt', { image })
      if (res.drafts.length === 0)
        pushToast('info', 'Struknya belum terbaca. Coba foto lebih dekat dan terang.')
      else showDrafts(res)
    } catch (err) {
      pushToast(
        'error',
        err instanceof ApiError ? err.message : 'Gagal membaca struk. Perlu koneksi internet.',
      )
    } finally {
      setBusy(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  function toggleMic() {
    if (listening) {
      recRef.current?.stop()
      return
    }
    const Ctor = getSpeechCtor()
    if (!Ctor) return
    const rec = new Ctor()
    rec.lang = 'id-ID'
    rec.interimResults = false
    rec.continuous = false
    const before = text
    rec.onresult = (e) => {
      const said = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? '')
        .join(' ')
        .trim()
      if (said) setText(before ? `${before}, ${said}` : said)
    }
    rec.onerror = (e) => {
      if (e.error === 'not-allowed') pushToast('error', 'Izinkan mikrofon dulu di pengaturan browser.')
    }
    rec.onend = () => setListening(false)
    recRef.current = rec
    setListening(true)
    rec.start()
  }

  function update(key: string, patch: Partial<QuickDraft>) {
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  }

  const ready = drafts.length > 0 && drafts.every((d) => d.amount > 0 && d.walletId && d.categoryId)
  const total = drafts.reduce((s, d) => s + (d.type === 'expense' ? d.amount : 0), 0)

  async function saveAll() {
    if (!ready) return
    setBusy('save')
    let saved = 0
    let queued = 0
    const alerts: string[] = []
    const remaining: Draft[] = []
    for (const d of drafts) {
      const body = {
        type: d.type,
        amount: d.amount,
        walletId: d.walletId ?? '',
        categoryId: d.categoryId ?? undefined,
        note: d.note.slice(0, MAX_NOTE_LENGTH),
        occurredOn: d.occurredOn,
      }
      try {
        const res = await api.post<CreateTxResult>('/transactions', body)
        saved++
        if (res.budgetAlert) {
          const a = res.budgetAlert
          alerts.push(
            a.status === 'over'
              ? `Anggaran ${a.categoryName} lewat: ${a.percent}% terpakai.`
              : `Anggaran ${a.categoryName} sudah ${a.percent}%.`,
          )
        }
      } catch (err) {
        if (isNetworkError(err)) {
          enqueue(body)
          queued++
        } else {
          remaining.push(d)
          pushToast('error', err instanceof ApiError ? err.message : 'Ada yang gagal disimpan.')
        }
      }
    }
    setBusy(null)
    setDrafts(remaining)
    if (remaining.length === 0) {
      setText('')
      setSource(null)
    }
    if (saved) pushToast('success', `${saved} transaksi tersimpan.`)
    if (queued) pushToast('info', `${queued} transaksi disimpan di HP, dikirim saat online.`)
    for (const a of alerts) pushToast('info', a)
    void queryClient.invalidateQueries()
  }

  return (
    <section aria-label="Catat cepat" className="rounded-2xl border border-line bg-surface">
      <div className="p-3">
        <label htmlFor="quick-text" className="sr-only">
          Tulis transaksi
        </label>
        <textarea
          id="quick-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void parse()
            }
          }}
          rows={2}
          maxLength={1000}
          placeholder="Tulis aja: kopi 18rb, gojek 25rb pakai gopay"
          className="block w-full resize-none bg-transparent text-[16px] leading-snug text-ink placeholder:text-muted/80 focus:outline-none"
        />
        {!text && drafts.length === 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setText(ex)}
                className="rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:border-pine hover:text-pine"
              >
                {ex}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="flex items-center gap-1 border-t border-line px-2 py-1.5">
        {speechSupported ? (
          <button
            type="button"
            onClick={toggleMic}
            aria-pressed={listening}
            aria-label={listening ? 'Berhenti merekam' : 'Catat pakai suara'}
            className={`flex size-10 items-center justify-center rounded-xl transition-colors ${
              listening ? 'bg-clay text-surface' : 'text-muted hover:bg-linen hover:text-ink'
            }`}
          >
            {listening ? <MicOff className="size-5" /> : <Mic className="size-5" />}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={!online || busy !== null}
          aria-label="Foto struk"
          className="flex size-10 items-center justify-center rounded-xl text-muted hover:bg-linen hover:text-ink disabled:opacity-40"
        >
          {busy === 'receipt' ? <Spinner /> : <Camera className="size-5" />}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void readReceipt(f)
          }}
        />
        <span className="ml-1 text-xs text-muted">
          {listening ? 'Mendengarkan…' : online ? '' : 'Offline'}
        </span>
        <button
          type="button"
          onClick={() => void parse()}
          disabled={!text.trim() || busy !== null}
          className="ml-auto flex h-10 items-center gap-1.5 rounded-xl bg-pine px-3.5 text-sm font-medium text-surface hover:bg-pine/90 disabled:opacity-40"
        >
          {busy === 'parse' ? <Spinner /> : <SendHorizontal className="size-4" />}
          Baca
        </button>
      </div>

      {drafts.length > 0 ? (
        <div className="border-t border-line px-3 pb-3 pt-2">
          <p className="mb-2 flex items-center gap-1.5 text-xs text-muted">
            <Sparkles className="size-3.5 text-pine" />
            {source === 'ai' ? 'Dibaca AI' : 'Dibaca otomatis'}. Cek dulu sebelum disimpan.
          </p>
          <ul className="divide-y divide-line">
            {drafts.map((d) => (
              <li key={d.key} className="space-y-2 py-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      update(d.key, {
                        type: d.type === 'expense' ? 'income' : 'expense',
                        categoryId: fallbackCategory(d.type === 'expense' ? 'income' : 'expense'),
                      })
                    }
                    className={`shrink-0 rounded-lg px-2 py-1 text-xs font-medium ${
                      d.type === 'expense' ? 'bg-clay/10 text-clay' : 'bg-income/10 text-income'
                    }`}
                  >
                    {d.type === 'expense' ? 'Keluar' : 'Masuk'}
                  </button>
                  <Input
                    value={d.note}
                    maxLength={MAX_NOTE_LENGTH}
                    aria-label="Catatan"
                    placeholder="Catatan"
                    onChange={(e) => update(d.key, { note: e.target.value })}
                    className="min-h-9 py-1.5"
                  />
                  <button
                    type="button"
                    aria-label="Buang baris ini"
                    onClick={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))}
                    className="shrink-0 rounded-lg p-2 text-muted hover:bg-linen hover:text-clay"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <AmountInput value={d.amount} onChange={(v) => update(d.key, { amount: v ?? 0 })} compact />
                  <Input
                    type="date"
                    aria-label="Tanggal"
                    value={d.occurredOn}
                    onChange={(e) => update(d.key, { occurredOn: e.target.value })}
                    className="min-h-9 py-1.5"
                  />
                  <Select
                    aria-label="Jenis"
                    value={d.categoryId ?? ''}
                    onChange={(e) => update(d.key, { categoryId: e.target.value || null })}
                    className="min-h-9 py-1.5"
                  >
                    <option value="">Pilih jenis…</option>
                    {data.categories
                      .filter((c) => c.kind === d.type)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </Select>
                  <Select
                    aria-label="Dompet"
                    value={d.walletId ?? ''}
                    onChange={(e) => update(d.key, { walletId: e.target.value || null })}
                    className="min-h-9 py-1.5"
                  >
                    {activeWallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center gap-2">
            <Button variant="ghost" onClick={() => setDrafts([])} disabled={busy === 'save'}>
              Batal
            </Button>
            <Button className="flex-1" onClick={() => void saveAll()} disabled={!ready || busy === 'save'}>
              {busy === 'save'
                ? 'Menyimpan…'
                : `Simpan ${drafts.length}${total ? ` · ${formatRupiah(total)}` : ''}`}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
