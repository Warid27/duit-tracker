// Monthly money insight. A rule-based version always works (offline, no AI);
// the AI version rewrites the same facts in the chosen tone.
import { formatRupiah } from './money'

export type InsightTone = 'santai' | 'tegas' | 'bijak'
export const INSIGHT_TONES: readonly InsightTone[] = ['santai', 'tegas', 'bijak']

export const INSIGHT_TONE_LABELS: Record<InsightTone, string> = {
  santai: 'Santai',
  tegas: 'Tegas',
  bijak: 'Bijak',
}

export interface InsightFacts {
  month: string
  income: number
  expense: number
  net: number
  expenseChangePercent: number | null
  projectedExpense: number | null
  topCategory: { name: string; total: number; percent: number } | null
  overBudget: { name: string; percent: number }[]
  nearBudget: { name: string; percent: number }[]
}

/** Short plain lines describing the month. Shared by the rule text and the AI prompt. */
export function factLines(f: InsightFacts): string[] {
  const lines: string[] = []
  lines.push(
    `Pemasukan ${formatRupiah(f.income)}, pengeluaran ${formatRupiah(f.expense)}, sisa ${formatRupiah(f.net)}.`,
  )
  if (f.topCategory) {
    lines.push(
      `Pengeluaran terbesar: ${f.topCategory.name} ${formatRupiah(f.topCategory.total)} (${f.topCategory.percent}%).`,
    )
  }
  if (f.expenseChangePercent !== null) {
    const dir = f.expenseChangePercent >= 0 ? 'naik' : 'turun'
    lines.push(`Dibanding bulan lalu, pengeluaran ${dir} ${Math.abs(f.expenseChangePercent)}%.`)
  }
  if (f.projectedExpense !== null)
    lines.push(`Proyeksi pengeluaran akhir bulan ${formatRupiah(f.projectedExpense)}.`)
  for (const b of f.overBudget) lines.push(`Anggaran ${b.name} sudah lewat (${b.percent}%).`)
  for (const b of f.nearBudget) lines.push(`Anggaran ${b.name} hampir habis (${b.percent}%).`)
  return lines
}

/** Deterministic advice in the chosen tone. Never empty. */
export function ruleInsight(f: InsightFacts, tone: InsightTone): string {
  if (f.income === 0 && f.expense === 0) {
    return tone === 'tegas'
      ? 'Belum ada catatan bulan ini. Mulai catat hari ini, sekecil apa pun.'
      : tone === 'bijak'
        ? 'Bulan ini masih kosong. Catatan kecil yang rutin lebih berguna daripada catatan besar yang jarang.'
        : 'Bulan ini masih bersih nih. Coba catat jajan pertamamu di kolom atas.'
  }
  const parts: string[] = []
  const over = f.overBudget[0]
  const near = f.nearBudget[0]
  if (over) {
    parts.push(
      tone === 'tegas'
        ? `Anggaran ${over.name} sudah jebol (${over.percent}%). Stop dulu belanja di situ sampai bulan depan.`
        : tone === 'bijak'
          ? `Anggaran ${over.name} sudah terlewati. Lihat lagi mana yang benar-benar perlu.`
          : `Anggaran ${over.name} udah lewat (${over.percent}%). Pelan-pelan dulu ya di situ.`,
    )
  } else if (near) {
    parts.push(
      tone === 'tegas'
        ? `${near.name} tinggal sedikit lagi (${near.percent}%). Rem sekarang.`
        : tone === 'bijak'
          ? `${near.name} sudah ${near.percent}% dari anggaran. Masih ada ruang untuk menahan diri.`
          : `${near.name} udah ${near.percent}% dari anggaran, hati-hati ya.`,
    )
  }
  if (f.net < 0) {
    parts.push(
      tone === 'tegas'
        ? `Pengeluaran melebihi pemasukan ${formatRupiah(-f.net)}. Kurangi yang bukan kebutuhan.`
        : tone === 'bijak'
          ? `Bulan ini keluar lebih banyak dari masuk, selisih ${formatRupiah(-f.net)}.`
          : `Bulan ini masih minus ${formatRupiah(-f.net)}. Yuk dikejar.`,
    )
  } else if (f.income > 0) {
    const rate = Math.round((f.net / f.income) * 100)
    parts.push(
      tone === 'tegas'
        ? `Kamu menyisihkan ${rate}% dari pemasukan.${rate < 20 ? ' Targetkan minimal 20%.' : ' Pertahankan.'}`
        : tone === 'bijak'
          ? `Sekitar ${rate}% pemasukan masih tersisa. Sisihkan sebagian ke target tabunganmu.`
          : `Masih sisa ${rate}% dari pemasukan. Mantap, lempar sebagian ke tabungan!`,
    )
  }
  if (f.topCategory && parts.length < 2) {
    parts.push(
      tone === 'tegas'
        ? `${f.topCategory.name} makan ${f.topCategory.percent}% pengeluaran. Itu tempat pertama untuk dipangkas.`
        : tone === 'bijak'
          ? `Porsi terbesar ada di ${f.topCategory.name} (${f.topCategory.percent}%).`
          : `Paling banyak keluar buat ${f.topCategory.name} (${f.topCategory.percent}%).`,
    )
  }
  return parts.join(' ')
}

const TONE_STYLE: Record<InsightTone, string> = {
  santai: 'santai dan bersahabat seperti teman, boleh sedikit bercanda, bahasa gaul ringan',
  tegas: 'tegas, lugas, langsung ke tindakan, tanpa basa-basi tapi tetap sopan',
  bijak: 'tenang dan bijak seperti mentor, memberi sudut pandang jangka panjang',
}

export function buildInsightPrompt(f: InsightFacts, tone: InsightTone): { system: string; user: string } {
  return {
    system: [
      'Kamu penasihat keuangan pribadi untuk orang Indonesia.',
      `Gaya bicara: ${TONE_STYLE[tone]}.`,
      'Tulis 2 sampai 3 kalimat saja dalam bahasa Indonesia, tanpa daftar, tanpa judul, tanpa emoji.',
      'Pakai hanya angka dari fakta yang diberikan. Jangan mengarang angka baru.',
      'Beri satu saran konkret yang bisa dilakukan minggu ini.',
    ].join('\n'),
    user: `Fakta bulan ${f.month}:\n${factLines(f).join('\n')}`,
  }
}
