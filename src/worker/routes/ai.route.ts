// AI routes: chat-to-track, receipt reading and the monthly insight.
// Rate-limited per user, since every call may spend Workers AI quota.
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { aiInsightQuerySchema, aiParseSchema, aiReceiptSchema } from '@shared/schemas'
import type { Db } from '../db/client'
import { requireAuth, type UserContext } from '../middleware/session'
import { checkRateLimit } from '../services/rate-limit.service'
import * as ai from '../services/ai.service'
import * as reports from '../services/reports.service'

type Bindings = Env
type Variables = { user: UserContext; db: Db }

/** Calls per user per 15 minutes. */
const AI_CALLS_PER_WINDOW = 60

export const aiRoute = new Hono<{ Bindings: Bindings; Variables: Variables }>()

aiRoute.use('*', requireAuth)

aiRoute.post('/parse', zValidator('json', aiParseSchema), async (c) => {
  const { userId } = c.get('user')
  const db = c.get('db')
  await checkRateLimit(db, `ai:${userId}`, AI_CALLS_PER_WINDOW)
  const ctx = await ai.quickContext(db, userId, c.env.APP_TIMEZONE)
  const data = await ai.parseText(c.env, ctx, c.req.valid('json').text)
  return c.json({ data })
})

aiRoute.post('/receipt', zValidator('json', aiReceiptSchema), async (c) => {
  const { userId } = c.get('user')
  const db = c.get('db')
  await checkRateLimit(db, `ai:${userId}`, AI_CALLS_PER_WINDOW)
  const ctx = await ai.quickContext(db, userId, c.env.APP_TIMEZONE)
  const data = await ai.parseReceipt(c.env, ctx, c.req.valid('json').image)
  return c.json({ data: data ?? { drafts: [], source: 'rules' as const } })
})

aiRoute.get('/insight', zValidator('query', aiInsightQuerySchema), async (c) => {
  const { userId } = c.get('user')
  const db = c.get('db')
  const q = c.req.valid('query')
  await checkRateLimit(db, `ai:${userId}`, AI_CALLS_PER_WINDOW)
  const month = reports.resolveMonth(q.month, c.env.APP_TIMEZONE)
  const facts = await ai.monthFacts(db, userId, month, c.env.APP_TIMEZONE)
  const result = await ai.insight(c.env, facts, q.tone)
  return c.json({ data: { month, tone: q.tone, ...result } })
})
