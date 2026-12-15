import { describe, expect, it } from 'vitest'
import {
  guessCategory,
  parseAmountToken,
  parseQuickEntry,
  type QuickContext,
} from '@shared/domain/quick-entry'

const ctx: QuickContext = {
  today: '2026-12-15',
  wallets: [
    { id: 'w-cash', name: 'Tunai', kind: 'cash' },
    { id: 'w-bank', name: 'Rekening Bank', kind: 'bank' },
    { id: 'w-ew', name: 'E-Wallet', kind: 'ewallet' },
  ],
  categories: [
    { id: 'c-food', name: 'Makan & Minum', kind: 'expense' },
    { id: 'c-trans', name: 'Transportasi', kind: 'expense' },
    { id: 'c-bill', name: 'Tagihan & Utilitas', kind: 'expense' },
    { id: 'c-fun', name: 'Hiburan', kind: 'expense' },
    { id: 'c-other', name: 'Lainnya', kind: 'expense' },
    { id: 'i-salary', name: 'Gaji', kind: 'income' },
    { id: 'i-other', name: 'Lainnya', kind: 'income' },
  ],
}

describe('parseAmountToken', () => {
  it.each([
    ['kopi 18rb', 18_000],
    ['kopi 18 ribu', 18_000],
    ['kopi 18k', 18_000],
    ['bensin 1,5jt', 1_500_000],
    ['laptop 2.5 juta', 2_500_000],
    ['makan Rp 25.000', 25_000],
    ['sewa 1.250.000', 1_250_000],
    ['parkir 5000', 5_000],
    ['kopi 18', 18_000],
  ])('%s -> %d', (input, expected) => {
    expect(parseAmountToken(input)?.amount).toBe(expected)
  })

  it('ignores "N hari lalu" and prefers amounts with a unit', () => {
    expect(parseAmountToken('kopi 2 hari lalu 18rb')?.amount).toBe(18_000)
  })

  it('returns null when there is no number', () => {
    expect(parseAmountToken('makan siang')).toBeNull()
  })
})

describe('parseQuickEntry', () => {
  it('splits several items and guesses categories', () => {
    const drafts = parseQuickEntry('kopi 18rb, gojek 25rb', ctx)
    expect(drafts).toHaveLength(2)
    expect(drafts[0]).toMatchObject({ type: 'expense', amount: 18_000, categoryId: 'c-food', note: 'kopi' })
    expect(drafts[1]).toMatchObject({ type: 'expense', amount: 25_000, categoryId: 'c-trans', note: 'gojek' })
  })

  it('keeps decimal commas inside amounts', () => {
    const drafts = parseQuickEntry('servis motor 1,5jt', ctx)
    expect(drafts).toHaveLength(1)
    expect(drafts[0]?.amount).toBe(1_500_000)
  })

  it('detects income and its category', () => {
    const [d] = parseQuickEntry('gajian 8jt masuk bca', ctx)
    expect(d).toMatchObject({ type: 'income', amount: 8_000_000, categoryId: 'i-salary', walletId: 'w-bank' })
  })

  it('applies a wallet and date mentioned once to every item', () => {
    const drafts = parseQuickEntry('kemarin pakai gopay: kopi 18rb dan parkir 5rb', ctx)
    expect(drafts).toHaveLength(2)
    for (const d of drafts) {
      expect(d.walletId).toBe('w-ew')
      expect(d.occurredOn).toBe('2026-12-14')
    }
  })

  it('reads "N hari lalu"', () => {
    const [d] = parseQuickEntry('nonton bioskop 3 hari lalu 50rb', ctx)
    expect(d).toMatchObject({ amount: 50_000, occurredOn: '2026-12-12', categoryId: 'c-fun' })
  })

  it('falls back to a generic category when nothing matches', () => {
    expect(guessCategory('beli sesuatu 10rb', 'expense', ctx.categories)).toBe('c-other')
  })

  it('returns nothing for text without amounts', () => {
    expect(parseQuickEntry('halo apa kabar', ctx)).toEqual([])
  })

  it('caps the number of items', () => {
    const text = Array.from({ length: 15 }, (_, i) => `jajan ${i + 1}rb`).join(', ')
    expect(parseQuickEntry(text, ctx)).toHaveLength(10)
  })
})
