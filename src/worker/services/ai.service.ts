// Workers AI wrapper. One small open model (Gemma 4, runs on Cloudflare, no
// API key) does three jobs: read a sentence into transactions, read a receipt
// photo, and write the monthly insight. Every caller has a rule-based fallback,
// so a missing binding, a quota hit or a bad answer never breaks the app.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { categories } from '../db/schema'
import { todayIn } from '@shared/domain/dates'
import { parseQuickEntry, type QuickContext, type QuickDraft } from '@shared/domain/quick-entry'
import {
  buildParsePrompt,
  buildReceiptPrompt,
  extractJson,
  mergeDrafts,
  normalizeAiDrafts,
  type ChatPrompt,
} from '@shared/domain/ai-drafts'
import { buildInsightPrompt, ruleInsight, type InsightFacts, type InsightTone } from '@shared/domain/insight'
import * as wallets from './wallets.service'
import * as reports from './reports.service'
import { BUDGET_WARNING_PERCENT } from '@shared/constants'

export const AI_MODEL = '@cf/google/gemma-4-26b-a4b-it'
const AI_TIMEOUT_MS = 15_000

export type AiSource = 'ai' | 'rules'

type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }

/** The binding is optional at runtime (local dev without Cloudflare auth, or AI turned off). */
function getAi(env: Env): Ai | undefined {
  return (env as { AI?: Ai }).AI
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('AI timeout')), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e: unknown) => {
        clearTimeout(t)
        reject(e instanceof Error ? e : new Error(String(e)))
      },
    )
  })
}

/** Read the text of an OpenAI-style or legacy Workers AI answer. */
export function answerText(out: unknown): string {
  if (!out || typeof out !== 'object') return ''
  const o = out as { choices?: { message?: { content?: unknown } }[]; response?: unknown }
  const content = o.choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  if (typeof o.response === 'string') return o.response
  return ''
}

async function runChat(
  env: Env,
  prompt: ChatPrompt,
  opts: { maxTokens: number; temperature: number; image?: string },
): Promise<string | null> {
  const ai = getAi(env)
  if (!ai) return null
  const userContent: string | ContentPart[] = opts.image
    ? [
        { type: 'text', text: prompt.user },
        { type: 'image_url', image_url: { url: opts.image } },
      ]
    : prompt.user
  try {
    const run = ai.run.bind(ai) as unknown as (
      model: string,
      inputs: Record<string, unknown>,
    ) => Promise<unknown>
    const out = await withTimeout(
      run(AI_MODEL, {
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: userContent },
        ],
        max_completion_tokens: opts.maxTokens,
        temperature: opts.temperature,
        chat_template_kwargs: { enable_thinking: false },
      }),
      AI_TIMEOUT_MS,
    )
    const text = answerText(out).trim()
    return text || null
  } catch (err) {
    console.warn('AI call failed:', err instanceof Error ? err.message : 'unknown')
    return null
  }
}

/** Names and ids the parser may map onto (active only). */
export async function quickContext(db: Db, userId: string, timezone: string): Promise<QuickContext> {
  const [walletList, categoryRows] = await Promise.all([
    wallets.listWallets(db, userId, false),
    db
      .select({ id: categories.id, name: categories.name, kind: categories.kind })
      .from(categories)
      .where(and(eq(categories.userId, userId), eq(categories.isArchived, false))),
  ])
  return {
    categories: categoryRows,
    wallets: walletList.map((w) => ({ id: w.id, name: w.name, kind: w.kind })),
    today: todayIn(timezone),
  }
}

export interface ParseResult {
  drafts: QuickDraft[]
  source: AiSource
}

export async function parseText(env: Env, ctx: QuickContext, text: string): Promise<ParseResult> {
  const heuristic = parseQuickEntry(text, ctx)
  const answer = await runChat(env, buildParsePrompt(text, ctx), { maxTokens: 600, temperature: 0.1 })
  const ai = answer ? normalizeAiDrafts(extractJson(answer), ctx) : null
  if (ai) return { drafts: mergeDrafts(ai, heuristic), source: 'ai' }
  return { drafts: heuristic, source: 'rules' }
}

export async function parseReceipt(env: Env, ctx: QuickContext, image: string): Promise<ParseResult | null> {
  const answer = await runChat(env, buildReceiptPrompt(ctx), { maxTokens: 300, temperature: 0, image })
  const ai = answer ? normalizeAiDrafts(extractJson(answer), ctx) : null
  if (!ai) return null
  return { drafts: ai.slice(0, 1), source: 'ai' }
}

export async function monthFacts(
  db: Db,
  userId: string,
  month: string,
  timezone: string,
): Promise<InsightFacts> {
  const s = await reports.summary(db, userId, month, timezone)
  const top = s.byCategory[0]
  return {
    month: s.month,
    income: s.income,
    expense: s.expense,
    net: s.net,
    expenseChangePercent: s.expenseChangePercent,
    projectedExpense: s.projectedExpense,
    topCategory: top ? { name: top.name, total: top.total, percent: top.percent } : null,
    overBudget: s.budgets.filter((b) => b.percent >= 100).map((b) => ({ name: b.name, percent: b.percent })),
    nearBudget: s.budgets
      .filter((b) => b.percent >= BUDGET_WARNING_PERCENT && b.percent < 100)
      .map((b) => ({ name: b.name, percent: b.percent })),
  }
}

export async function insight(
  env: Env,
  facts: InsightFacts,
  tone: InsightTone,
): Promise<{ text: string; source: AiSource }> {
  const empty = facts.income === 0 && facts.expense === 0
  if (!empty) {
    const answer = await runChat(env, buildInsightPrompt(facts, tone), { maxTokens: 220, temperature: 0.6 })
    const text = answer?.replace(/\s+/g, ' ').trim()
    if (text && text.length > 20) return { text: text.slice(0, 600), source: 'ai' }
  }
  return { text: ruleInsight(facts, tone), source: 'rules' }
}
