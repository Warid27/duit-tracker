import { describe, expect, it } from 'vitest'
import { extractJson, mergeDrafts, normalizeAiDrafts, buildParsePrompt } from '@shared/domain/ai-drafts'
import type { QuickContext } from '@shared/domain/quick-entry'
import { answerText } from '@worker/services/ai.service'
import { nextSavedAmount } from '@worker/services/goals.service'
import { aiReceiptSchema, contributeGoalSchema, createGoalSchema } from '@shared/schemas'

const ctx: QuickContext = {
  today: '2026-12-15',
  wallets: [
    { id: 'w-cash', name: 'Tunai', kind: 'cash' },
    { id: 'w-ew', name: 'E-Wallet', kind: 'ewallet' },
  ],
  categories: [
    { id: 'c-food', name: 'Makan & Minum', kind: 'expense' },
    { id: 'c-trans', name: 'Transportasi', kind: 'expense' },
    { id: 'c-pay', name: 'Gaji', kind: 'income' },
  ],
}

describe('extractJson', () => {
  it('reads JSON wrapped in fences and prose', () => {
    expect(extractJson('Ini hasilnya:\n```json\n{"items":[{"amount":5}]}\n```')).toEqual({
      items: [{ amount: 5 }],
    })
  })
  it('reads a bare array', () => {
    expect(extractJson('[{"a":1}]')).toEqual([{ a: 1 }])
  })
  it('returns null for broken JSON or no JSON', () => {
    expect(extractJson('{"items": [')).toBeNull()
    expect(extractJson('maaf, tidak bisa')).toBeNull()
    expect(extractJson('')).toBeNull()
  })
})

describe('normalizeAiDrafts', () => {
  it('maps names onto ids and keeps valid items only', () => {
    const out = normalizeAiDrafts(
      {
        items: [
          {
            type: 'expense',
            amount: 18000,
            note: 'kopi',
            category: 'makan & minum',
            wallet: 'e-wallet',
            date: '2026-12-14',
          },
          {
            type: 'expense',
            amount: 'Rp 25.000',
            note: 'ojek',
            category: 'Transport',
            wallet: null,
            date: null,
          },
          { type: 'expense', amount: 0, note: 'nol' },
          { type: 'income', amount: 5_000_000, note: 'gaji', category: 'Gaji', date: '2099-01-01' },
          'rubbish',
        ],
      },
      ctx,
    )
    expect(out).toEqual([
      {
        type: 'expense',
        amount: 18000,
        note: 'kopi',
        categoryId: 'c-food',
        walletId: 'w-ew',
        occurredOn: '2026-12-14',
      },
      {
        type: 'expense',
        amount: 25000,
        note: 'ojek',
        categoryId: 'c-trans',
        walletId: null,
        occurredOn: '2026-12-15',
      },
      {
        type: 'income',
        amount: 5_000_000,
        note: 'gaji',
        categoryId: 'c-pay',
        walletId: null,
        occurredOn: '2026-12-15',
      },
    ])
  })
  it('never maps an income onto an expense category', () => {
    const out = normalizeAiDrafts([{ type: 'income', amount: 1000, category: 'Transportasi' }], ctx)
    expect(out?.[0]?.categoryId).toBeNull()
  })
  it('returns null when nothing is usable', () => {
    expect(normalizeAiDrafts({ items: [] }, ctx)).toBeNull()
    expect(normalizeAiDrafts({ foo: 1 }, ctx)).toBeNull()
    expect(normalizeAiDrafts(null, ctx)).toBeNull()
  })
})

describe('mergeDrafts', () => {
  it('fills gaps from the heuristic at the same index', () => {
    const merged = mergeDrafts(
      [
        {
          type: 'expense',
          amount: 1000,
          note: '',
          categoryId: null,
          walletId: null,
          occurredOn: '2026-12-15',
        },
      ],
      [
        {
          type: 'expense',
          amount: 1000,
          note: 'parkir',
          categoryId: 'c-trans',
          walletId: 'w-cash',
          occurredOn: '2026-12-15',
        },
      ],
    )
    expect(merged[0]).toMatchObject({ note: 'parkir', categoryId: 'c-trans', walletId: 'w-cash' })
  })
})

describe('buildParsePrompt', () => {
  it('lists names, not ids, and caps the input', () => {
    const p = buildParsePrompt('x'.repeat(2000), ctx)
    expect(p.system).toContain('Makan & Minum')
    expect(p.system).not.toContain('c-food')
    expect(p.user).toHaveLength(1000)
  })
})

describe('answerText', () => {
  it('reads OpenAI-style and legacy answers', () => {
    expect(answerText({ choices: [{ message: { content: 'hai' } }] })).toBe('hai')
    expect(answerText({ response: 'halo' })).toBe('halo')
    expect(answerText(null)).toBe('')
  })
})

describe('goals', () => {
  it('adds and takes out, never below zero', () => {
    expect(nextSavedAmount(1000, 500)).toBe(1500)
    expect(nextSavedAmount(1000, -1000)).toBe(0)
    expect(() => nextSavedAmount(1000, -1001)).toThrow()
  })
  it('validates goal input', () => {
    expect(
      createGoalSchema.safeParse({ name: 'Laptop', targetAmount: 10_000_000, color: 'sage' }).success,
    ).toBe(true)
    expect(createGoalSchema.safeParse({ name: '', targetAmount: 10, color: 'sage' }).success).toBe(false)
    expect(createGoalSchema.safeParse({ name: 'X', targetAmount: 0, color: 'sage' }).success).toBe(false)
    expect(contributeGoalSchema.safeParse({ amount: 0 }).success).toBe(false)
    expect(contributeGoalSchema.safeParse({ amount: -5000 }).success).toBe(true)
  })
  it('accepts only image data URIs for receipts', () => {
    expect(aiReceiptSchema.safeParse({ image: 'data:image/jpeg;base64,AAAA' }).success).toBe(true)
    expect(aiReceiptSchema.safeParse({ image: 'https://evil.example/x.jpg' }).success).toBe(false)
    expect(aiReceiptSchema.safeParse({ image: 'data:text/html;base64,AAAA' }).success).toBe(false)
  })
})
