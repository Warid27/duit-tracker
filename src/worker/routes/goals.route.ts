// Savings goal ("Target") routes.
import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import {
  contributeGoalSchema,
  createGoalSchema,
  includeArchivedQuerySchema,
  updateGoalSchema,
} from '@shared/schemas'
import type { Db } from '../db/client'
import { requireAuth, type UserContext } from '../middleware/session'
import * as goals from '../services/goals.service'

type Bindings = Env
type Variables = { user: UserContext; db: Db }

export const goalsRoute = new Hono<{ Bindings: Bindings; Variables: Variables }>()

goalsRoute.use('*', requireAuth)

goalsRoute.get('/', zValidator('query', includeArchivedQuerySchema), async (c) => {
  const { userId } = c.get('user')
  const items = await goals.listGoals(c.get('db'), userId, c.req.valid('query').includeArchived ?? false)
  return c.json({ data: { items } })
})

goalsRoute.post('/', zValidator('json', createGoalSchema), async (c) => {
  const { userId } = c.get('user')
  const row = await goals.createGoal(c.get('db'), userId, c.req.valid('json'))
  return c.json({ data: row }, 201)
})

goalsRoute.patch('/:id', zValidator('json', updateGoalSchema), async (c) => {
  const { userId } = c.get('user')
  const row = await goals.updateGoal(c.get('db'), userId, c.req.param('id'), c.req.valid('json'))
  return c.json({ data: row })
})

goalsRoute.post('/:id/contribute', zValidator('json', contributeGoalSchema), async (c) => {
  const { userId } = c.get('user')
  const row = await goals.contribute(c.get('db'), userId, c.req.param('id'), c.req.valid('json').amount)
  return c.json({ data: row })
})

goalsRoute.delete('/:id', async (c) => {
  const { userId } = c.get('user')
  await goals.deleteGoal(c.get('db'), userId, c.req.param('id'))
  return c.body(null, 204)
})
