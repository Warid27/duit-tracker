// Quick entry parser (chat-to-track). Turns casual Indonesian text such as
// "kopi 18rb, gojek 25rb pakai gopay" into draft transactions. Pure and
// deterministic: used as the offline fallback and as the hint fed to the AI.
import { addDays, toDateString, tryParseDate } from './dates'

export type QuickType = 'income' | 'expense'

export interface QuickCategory {
  id: string
  name: string
  kind: 'income' | 'expense'
}

export interface QuickWallet {
  id: string
  name: string
  kind?: string
}

export interface QuickDraft {
  type: QuickType
  amount: number
  note: string
  categoryId: string | null
  walletId: string | null
  occurredOn: string
}

export interface QuickContext {
  categories: readonly QuickCategory[]
  wallets: readonly QuickWallet[]
  today: string
}

const MAX_ITEMS = 10

/** Multipliers for Indonesian money shorthand. */
const UNIT_MULTIPLIER: Record<string, number> = {
  rb: 1_000,
  ribu: 1_000,
  k: 1_000,
  rbu: 1_000,
  jt: 1_000_000,
  juta: 1_000_000,
  m: 1_000_000,
  mio: 1_000_000,
}

// "Rp 1.250.000" | "1,5jt" | "25 rb" | "18k" | "15000" | "15"
const AMOUNT_RE = /(?:rp\.?\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(rb|ribu|rbu|k|jt|juta|mio|m)?\b/i

const INCOME_WORDS = [
  'gaji',
  'gajian',
  'bonus',
  'thr',
  'dapat',
  'dapet',
  'dikasih',
  'terima',
  'diterima',
  'pemasukan',
  'masuk',
  'jual',
  'jualan',
  'untung',
  'cashback',
  'refund',
  'freelance',
  'project',
  'proyek',
  'komisi',
  'hadiah',
  'angpao',
  'transferan',
]

/** Keyword groups mapped to words that tend to appear in category names. */
const CATEGORY_HINTS: { keywords: string[]; names: string[] }[] = [
  {
    keywords: [
      'makan',
      'minum',
      'kopi',
      'ngopi',
      'nasi',
      'bakso',
      'mie',
      'sarapan',
      'siang',
      'malam',
      'jajan',
      'snack',
      'cemilan',
      'warung',
      'resto',
      'restoran',
      'cafe',
      'kafe',
      'gofood',
      'grabfood',
      'shopeefood',
      'teh',
      'boba',
      'roti',
      'ayam',
      'sate',
      'martabak',
      'gorengan',
    ],
    names: ['makan', 'minum', 'kuliner', 'food'],
  },
  {
    keywords: [
      'gojek',
      'goride',
      'gocar',
      'grab',
      'grabbike',
      'grabcar',
      'ojol',
      'ojek',
      'bensin',
      'pertalite',
      'pertamax',
      'parkir',
      'tol',
      'krl',
      'mrt',
      'lrt',
      'kereta',
      'busway',
      'transjakarta',
      'bus',
      'taksi',
      'taxi',
      'angkot',
      'tiket',
      'maxim',
    ],
    names: ['transport', 'perjalanan'],
  },
  {
    keywords: [
      'indomaret',
      'alfamart',
      'alfamidi',
      'supermarket',
      'sayur',
      'beras',
      'telur',
      'minyak',
      'sabun',
      'sampo',
      'galon',
      'gas',
      'harian',
      'pasar',
      'dapur',
    ],
    names: ['belanja harian', 'harian', 'kebutuhan', 'groceries'],
  },
  {
    keywords: [
      'listrik',
      'pln',
      'token',
      'pdam',
      'air',
      'internet',
      'wifi',
      'indihome',
      'pulsa',
      'kuota',
      'paket data',
      'bpjs',
      'tagihan',
      'iuran',
    ],
    names: ['tagihan', 'utilitas'],
  },
  {
    keywords: ['sewa', 'kos', 'kost', 'kontrakan', 'cicilan', 'kredit', 'angsuran'],
    names: ['sewa', 'cicilan'],
  },
  {
    keywords: ['obat', 'dokter', 'apotek', 'klinik', 'rumah sakit', 'vitamin', 'periksa', 'gigi'],
    names: ['kesehatan'],
  },
  {
    keywords: [
      'netflix',
      'spotify',
      'youtube',
      'disney',
      'nonton',
      'bioskop',
      'film',
      'game',
      'steam',
      'konser',
      'karaoke',
      'liburan',
      'hiburan',
    ],
    names: ['hiburan'],
  },
  {
    keywords: [
      'shopee',
      'tokopedia',
      'tokped',
      'lazada',
      'baju',
      'celana',
      'sepatu',
      'tas',
      'gadget',
      'online',
    ],
    names: ['belanja lainnya', 'belanja', 'shopping'],
  },
  { keywords: ['buku', 'kursus', 'kelas', 'sekolah', 'kuliah', 'spp', 'udemy'], names: ['pendidikan'] },
  {
    keywords: ['donasi', 'sedekah', 'zakat', 'infaq', 'infak', 'kondangan', 'sumbangan', 'kado', 'traktir'],
    names: ['sosial', 'donasi'],
  },
  // Income
  { keywords: ['gaji', 'gajian'], names: ['gaji'] },
  { keywords: ['bonus', 'thr', 'komisi', 'cashback'], names: ['bonus'] },
  {
    keywords: ['freelance', 'project', 'proyek', 'jual', 'jualan', 'untung', 'usaha'],
    names: ['usaha', 'freelance'],
  },
  { keywords: ['hadiah', 'angpao', 'dikasih', 'kado'], names: ['hadiah'] },
]

const WALLET_ALIASES: { keywords: string[]; kinds: string[]; names: string[] }[] = [
  { keywords: ['cash', 'tunai', 'uang tunai', 'dompet'], kinds: ['cash'], names: ['tunai', 'cash'] },
  {
    keywords: ['gopay', 'ovo', 'dana', 'shopeepay', 'linkaja', 'ewallet', 'e-wallet', 'qris'],
    kinds: ['ewallet'],
    names: ['wallet', 'gopay', 'ovo', 'dana', 'shopeepay'],
  },
  {
    keywords: [
      'bca',
      'bni',
      'bri',
      'mandiri',
      'jago',
      'seabank',
      'blu',
      'rekening',
      'bank',
      'transfer',
      'debit',
    ],
    kinds: ['bank'],
    names: ['bank', 'rekening', 'bca', 'bni', 'bri', 'mandiri'],
  },
]

function normalize(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
}

function hasWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text)
}

const DATE_PHRASE_RE = /\b\d{1,2}\s*hari\s*(?:yang\s*)?lalu\b/gi

function valueOf(raw: string, unit: string | undefined): number {
  const groupedThousands = /^\d{1,3}(?:[.,]\d{3})+$/.test(raw)
  if (unit) {
    // With a unit, "," and "." act as a decimal separator ("1,5jt").
    const v = groupedThousands ? Number(raw.replace(/[.,]/g, '')) : Number(raw.replace(',', '.'))
    return v * (UNIT_MULTIPLIER[unit] ?? 1)
  }
  if (groupedThousands) return Number(raw.replace(/[.,]/g, ''))
  const v = Number(raw.replace(',', '.'))
  return v > 0 && v < 1000 ? v * 1000 : v
}

/**
 * Parse the amount in a segment. Amounts with a unit ("18rb", "1,5jt") or "Rp"
 * win over bare numbers; bare numbers below 1.000 read as thousands ("kopi 18").
 */
export function parseAmountToken(segment: string): { amount: number; match: string } | null {
  const text = segment.replace(DATE_PHRASE_RE, (m) => ' '.repeat(m.length))
  const re = new RegExp(AMOUNT_RE.source, 'gi')
  let best: { amount: number; match: string; score: number } | null = null
  for (const m of text.matchAll(re)) {
    const raw = m[1]
    if (!raw) continue
    const unit = m[2]?.toLowerCase()
    const amount = Math.round(valueOf(raw, unit))
    if (!Number.isFinite(amount) || amount <= 0) continue
    const score = (unit ? 2 : 0) + (/^rp/i.test(m[0]) ? 2 : 0) + (raw.replace(/\D/g, '').length >= 4 ? 1 : 0)
    if (!best || score > best.score) best = { amount, match: m[0], score }
  }
  return best ? { amount: best.amount, match: best.match } : null
}

function splitSegments(text: string): string[] {
  return text
    .split(/\n|;|,(?!\d)|\s\+\s|\s(?:dan|terus|trus)\s/i)
    .map((s) => s.trim())
    .filter(Boolean)
}

function resolveDate(segment: string, fallback: string, today: string): string {
  const s = normalize(segment)
  const base = tryParseDate(today)
  if (!base) return fallback
  if (/\bkemarin\s*lusa\b/.test(s)) return toDateString(addDays(base, -2))
  if (hasWord(s, 'kemarin') || hasWord(s, 'kemaren') || hasWord(s, 'kmrn'))
    return toDateString(addDays(base, -1))
  const ago = /(\d{1,2})\s*hari\s*(?:yang\s*)?lalu/.exec(s)
  if (ago?.[1]) return toDateString(addDays(base, -Math.min(60, Number(ago[1]))))
  if (hasWord(s, 'hari ini') || hasWord(s, 'tadi')) return today
  return fallback
}

function detectType(segment: string): QuickType {
  const s = normalize(segment)
  if (/^\s*\+/.test(segment)) return 'income'
  return INCOME_WORDS.some((w) => hasWord(s, w)) ? 'income' : 'expense'
}

/** Best category for a segment: exact name mention first, then keyword hints. */
export function guessCategory(
  segment: string,
  type: QuickType,
  categories: readonly QuickCategory[],
): string | null {
  const s = normalize(segment)
  const pool = categories.filter((c) => c.kind === type)
  if (pool.length === 0) return null

  // 1. The category's own name (or its first word) appears in the text.
  for (const c of pool) {
    const name = normalize(c.name)
    const first = name.split(/[\s&/]+/)[0] ?? name
    if (hasWord(s, name) || (first.length >= 4 && hasWord(s, first))) return c.id
  }
  // 2. Keyword hints -> category whose name contains a hinted word.
  for (const hint of CATEGORY_HINTS) {
    if (!hint.keywords.some((k) => hasWord(s, k))) continue
    const hit = pool.find((c) => hint.names.some((n) => normalize(c.name).includes(n)))
    if (hit) return hit.id
  }
  // 3. A generic bucket.
  const other = pool.find((c) => /lain/.test(normalize(c.name)))
  return other?.id ?? null
}

export function guessWallet(segment: string, wallets: readonly QuickWallet[]): string | null {
  const s = normalize(segment)
  for (const w of wallets) {
    if (hasWord(s, normalize(w.name))) return w.id
  }
  for (const alias of WALLET_ALIASES) {
    const word = alias.keywords.find((k) => hasWord(s, k))
    if (!word) continue
    const byName = wallets.find((w) => normalize(w.name).includes(word))
    if (byName) return byName.id
    const byKind = wallets.find((w) => w.kind && alias.kinds.includes(w.kind))
    if (byKind) return byKind.id
    const byAlias = wallets.find((w) => alias.names.some((n) => normalize(w.name).includes(n)))
    if (byAlias) return byAlias.id
  }
  return null
}

function cleanNote(segment: string, amountMatch: string): string {
  return segment
    .replace(amountMatch, ' ')
    .replace(/\b(pakai|pake|via|dari|lewat|bayar|pakek)\s+\S+/gi, ' ')
    .replace(/\b(kemarin|kemaren|kmrn|tadi|hari ini|\d+\s*hari\s*lalu)\b/gi, ' ')
    .replace(/^\s*[+-]\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 200)
}

/**
 * Parse free text into drafts. Text without any amount yields nothing.
 * A wallet or date mentioned once applies to every item in the message.
 */
export function parseQuickEntry(text: string, ctx: QuickContext): QuickDraft[] {
  const segments = splitSegments(text.slice(0, 1000))
  const sharedWallet = guessWallet(text, ctx.wallets)
  const sharedDate = resolveDate(text, ctx.today, ctx.today)
  const drafts: QuickDraft[] = []
  for (const seg of segments) {
    const parsed = parseAmountToken(seg)
    if (!parsed) continue
    const type = detectType(seg)
    drafts.push({
      type,
      amount: parsed.amount,
      note: cleanNote(seg, parsed.match),
      categoryId: guessCategory(seg, type, ctx.categories),
      walletId: guessWallet(seg, ctx.wallets) ?? sharedWallet,
      occurredOn: resolveDate(seg, sharedDate, ctx.today),
    })
    if (drafts.length >= MAX_ITEMS) break
  }
  return drafts
}
