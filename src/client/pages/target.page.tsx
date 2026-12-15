// Target: savings goals with progress, add or take out money.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, Pencil, Plus } from 'lucide-react'
import { PALETTE_COLORS, type PaletteColor } from '@shared/constants'
import { formatRupiah } from '@shared/domain/money'
import { ApiError, api } from '@/lib/api'
import { useApp } from '@/lib/app-context'
import type { Goal } from '@/lib/types'
import { AmountInput } from '@/components/ui/amount-input'
import { Button, EmptyState, Field, Input, Modal, PageSpinner } from '@/components/ui/primitives'

function monthsLeft(deadline: string | null): number | null {
  if (!deadline) return null
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
  const [y1, m1] = today.split('-').map(Number)
  const [y2, m2] = deadline.split('-').map(Number)
  if (!y1 || !m1 || !y2 || !m2) return null
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1))
}

function GoalForm({ goal, onDone }: { goal?: Goal; onDone: () => void }) {
  const { pushToast } = useApp()
  const qc = useQueryClient()
  const [name, setName] = useState(goal?.name ?? '')
  const [target, setTarget] = useState<number | null>(goal?.targetAmount ?? null)
  const [saved, setSaved] = useState<number | null>(goal ? null : 0)
  const [deadline, setDeadline] = useState(goal?.deadline ?? '')
  const [color, setColor] = useState<PaletteColor>((goal?.color as PaletteColor | undefined) ?? 'sea')
  const save = useMutation({
    mutationFn: () => {
      const body = { name, targetAmount: target, color, deadline: deadline || null }
      return goal
        ? api.patch<Goal>(`/goals/${goal.id}`, body)
        : api.post<Goal>('/goals', { ...body, savedAmount: saved ?? 0 })
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['goals'] })
      pushToast('success', goal ? 'Target diperbarui.' : 'Target dibuat.')
      onDone()
    },
    onError: (e: unknown) => pushToast('error', e instanceof ApiError ? e.message : 'Gagal menyimpan.'),
  })
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <Field label="Nama target">
        <Input
          value={name}
          maxLength={40}
          placeholder="Misal: Dana darurat"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="Jumlah yang dituju">
        <AmountInput value={target} onChange={setTarget} />
      </Field>
      {!goal ? (
        <Field label="Sudah terkumpul (opsional)">
          <AmountInput value={saved} onChange={setSaved} compact />
        </Field>
      ) : null}
      <Field label="Tenggat (opsional)">
        <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
      </Field>
      <div>
        <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">Warna</p>
        <div className="flex gap-2">
          {PALETTE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
              className={`size-8 rounded-full ${color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : ''}`}
              style={{ backgroundColor: `var(--c-${c})` }}
            />
          ))}
        </div>
      </div>
      <Button type="submit" className="w-full" disabled={!name.trim() || !target || save.isPending}>
        {save.isPending ? 'Menyimpan…' : 'Simpan'}
      </Button>
    </form>
  )
}

function ContributeForm({ goal, onDone }: { goal: Goal; onDone: () => void }) {
  const { pushToast } = useApp()
  const qc = useQueryClient()
  const [amount, setAmount] = useState<number | null>(null)
  const [mode, setMode] = useState<'in' | 'out'>('in')
  const save = useMutation({
    mutationFn: () =>
      api.post<Goal>(`/goals/${goal.id}/contribute`, { amount: mode === 'in' ? amount : -(amount ?? 0) }),
    onSuccess: (g) => {
      void qc.invalidateQueries({ queryKey: ['goals'] })
      pushToast(
        'success',
        g.savedAmount >= g.targetAmount ? `Target ${g.name} tercapai. Selamat!` : 'Tersimpan.',
      )
      onDone()
    },
    onError: (e: unknown) => pushToast('error', e instanceof ApiError ? e.message : 'Gagal menyimpan.'),
  })
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (amount) save.mutate()
      }}
    >
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-linen p-1">
        {(['in', 'out'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`min-h-10 rounded-lg text-sm font-medium ${mode === m ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}
          >
            {m === 'in' ? 'Tambah' : 'Ambil'}
          </button>
        ))}
      </div>
      <AmountInput value={amount} onChange={setAmount} autoFocus />
      <p className="text-xs text-muted">
        Terkumpul {formatRupiah(goal.savedAmount)} dari {formatRupiah(goal.targetAmount)}. Ini hanya mencatat
        isi target, saldo dompet tidak berubah.
      </p>
      <Button type="submit" className="w-full" disabled={!amount || save.isPending}>
        {save.isPending ? 'Menyimpan…' : mode === 'in' ? 'Tambah ke target' : 'Ambil dari target'}
      </Button>
    </form>
  )
}

export function TargetPage() {
  const { pushToast } = useApp()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['goals'], queryFn: () => api.get<{ items: Goal[] }>('/goals') })
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Goal | null>(null)
  const [contributing, setContributing] = useState<Goal | null>(null)
  const archive = useMutation({
    mutationFn: (g: Goal) => api.patch<Goal>(`/goals/${g.id}`, { isArchived: true }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['goals'] })
      pushToast('info', 'Target diarsipkan.')
    },
  })

  if (q.isPending) return <PageSpinner />
  if (q.isError) return <p className="text-sm text-clay">Gagal memuat target. Coba lagi saat online.</p>
  const items = q.data.items
  const totalSaved = items.reduce((s, g) => s + g.savedAmount, 0)

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Target</h1>
          {items.length ? (
            <p className="mt-0.5 text-sm text-muted tabular-nums">Terkumpul {formatRupiah(totalSaved)}</p>
          ) : null}
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="size-4" /> Target baru
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="Belum ada target"
          hint="Mau nabung buat apa? Dana darurat, liburan, laptop baru."
        />
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {items.map((g) => {
            const pct = Math.min(100, Math.round((g.savedAmount / g.targetAmount) * 100))
            const left = Math.max(0, g.targetAmount - g.savedAmount)
            const months = monthsLeft(g.deadline)
            const perMonth = months && left ? Math.ceil(left / months) : null
            return (
              <li key={g.id} className="py-4">
                <div className="flex items-start gap-3">
                  <span
                    className="mt-1.5 size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: `var(--c-${g.color})` }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate font-medium text-ink">{g.name}</p>
                      <p className="shrink-0 text-sm tabular-nums text-muted">{pct}%</p>
                    </div>
                    <p className="text-sm tabular-nums text-ink-soft">
                      {formatRupiah(g.savedAmount)}{' '}
                      <span className="text-muted">/ {formatRupiah(g.targetAmount)}</span>
                    </p>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-linen">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: `var(--c-${g.color})` }}
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-muted">
                      {left === 0
                        ? 'Tercapai.'
                        : perMonth
                          ? `Kurang ${formatRupiah(left)}, sekitar ${formatRupiah(perMonth)} per bulan sampai tenggat.`
                          : `Kurang ${formatRupiah(left)}.`}
                    </p>
                    <div className="mt-2 flex gap-1">
                      <Button
                        variant="secondary"
                        className="min-h-9 py-1.5"
                        onClick={() => setContributing(g)}
                      >
                        Tambah / ambil
                      </Button>
                      <Button
                        variant="ghost"
                        className="min-h-9 px-2.5 py-1.5"
                        aria-label="Ubah target"
                        onClick={() => setEditing(g)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        className="min-h-9 px-2.5 py-1.5"
                        aria-label="Arsipkan target"
                        onClick={() => archive.mutate(g)}
                      >
                        <Archive className="size-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} title="Target baru">
        <GoalForm onDone={() => setCreating(false)} />
      </Modal>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Ubah target">
        {editing ? <GoalForm goal={editing} onDone={() => setEditing(null)} /> : null}
      </Modal>
      <Modal
        open={contributing !== null}
        onClose={() => setContributing(null)}
        title={contributing?.name ?? ''}
      >
        {contributing ? <ContributeForm goal={contributing} onDone={() => setContributing(null)} /> : null}
      </Modal>
    </div>
  )
}
