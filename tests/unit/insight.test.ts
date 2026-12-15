import { describe, expect, it } from 'vitest'
import { buildInsightPrompt, factLines, ruleInsight, type InsightFacts } from '@shared/domain/insight'

const base: InsightFacts = {
  month: '2026-12',
  income: 10_000_000,
  expense: 6_000_000,
  net: 4_000_000,
  expenseChangePercent: 12,
  projectedExpense: 8_000_000,
  topCategory: { name: 'Makan & Minum', total: 2_400_000, percent: 40 },
  overBudget: [],
  nearBudget: [],
}

describe('insight', () => {
  it('gives a non-empty message for every tone', () => {
    for (const tone of ['santai', 'tegas', 'bijak'] as const) {
      expect(ruleInsight(base, tone).length).toBeGreaterThan(10)
    }
  })
  it('puts an overrun budget first', () => {
    const text = ruleInsight({ ...base, overBudget: [{ name: 'Hiburan', percent: 130 }] }, 'tegas')
    expect(text.startsWith('Anggaran Hiburan')).toBe(true)
  })
  it('handles an empty month', () => {
    expect(ruleInsight({ ...base, income: 0, expense: 0, net: 0, topCategory: null }, 'santai')).toContain(
      'catat',
    )
  })
  it('mentions a negative month', () => {
    expect(ruleInsight({ ...base, income: 1_000_000, net: -5_000_000 }, 'bijak')).toContain('Rp')
  })
  it('feeds only known facts to the prompt', () => {
    const p = buildInsightPrompt(base, 'santai')
    expect(p.user).toContain('Makan & Minum')
    expect(factLines(base).length).toBeGreaterThanOrEqual(4)
  })
})
