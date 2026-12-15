// Savings goals ("Target"). The saved amount lives on the goal; adding to a
// goal does not move money between wallets (kept simple on purpose).
import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { goals } from '../db/schema'
import { AppError } from '../lib/errors'
import { MAX_AMOUNT } from '@shared/constants'
import type { CreateGoalInput, UpdateGoalInput } from '@shared/schemas'

export async function listGoals(db: Db, userId: string, includeArchived: boolean) {
  const conds = [eq(goals.userId, userId)]
  if (!includeArchived) conds.push(eq(goals.isArchived, false))
  return db
    .select()
    .from(goals)
    .where(and(...conds))
    .orderBy(asc(goals.isArchived), asc(goals.createdAt))
}

async function getOwned(db: Db, userId: string, id: string) {
  const row = await db
    .select()
    .from(goals)
    .where(and(eq(goals.id, id), eq(goals.userId, userId)))
    .get()
  if (!row) throw AppError.notFound('Target tidak ditemukan.')
  return row
}

export async function createGoal(db: Db, userId: string, input: CreateGoalInput) {
  if (input.savedAmount < 0) throw AppError.validation('Saldo awal target tidak boleh minus.')
  const rows = await db
    .insert(goals)
    .values({
      userId,
      name: input.name,
      targetAmount: input.targetAmount,
      savedAmount: input.savedAmount,
      color: input.color,
      deadline: input.deadline ?? null,
    })
    .returning()
  return rows[0]
}

export async function updateGoal(db: Db, userId: string, id: string, input: UpdateGoalInput) {
  await getOwned(db, userId, id)
  const rows = await db
    .update(goals)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.targetAmount !== undefined ? { targetAmount: input.targetAmount } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
      ...(input.isArchived !== undefined ? { isArchived: input.isArchived } : {}),
    })
    .where(and(eq(goals.id, id), eq(goals.userId, userId)))
    .returning()
  return rows[0]
}

/** Pure: next saved amount after adding `delta`. Taking out more than saved is refused. */
export function nextSavedAmount(current: number, delta: number): number {
  const next = current + delta
  if (next < 0) throw AppError.validation('Nominal yang diambil melebihi isi target.')
  if (next > MAX_AMOUNT) throw AppError.validation('Nominal terlalu besar.')
  return next
}

export async function contribute(db: Db, userId: string, id: string, delta: number) {
  const goal = await getOwned(db, userId, id)
  const savedAmount = nextSavedAmount(goal.savedAmount, delta)
  const rows = await db
    .update(goals)
    .set({ savedAmount })
    .where(and(eq(goals.id, id), eq(goals.userId, userId)))
    .returning()
  return rows[0]
}

export async function deleteGoal(db: Db, userId: string, id: string) {
  await getOwned(db, userId, id)
  await db.delete(goals).where(and(eq(goals.id, id), eq(goals.userId, userId)))
}
