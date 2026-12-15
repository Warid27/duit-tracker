// Offline outbox: transactions written while offline wait in localStorage and
// are sent when the connection comes back. Only new transactions are queued;
// edits and deletes need a connection. No secrets are stored here.
import { api, ApiError } from './api'

const KEY = 'duit.outbox.v1'

export interface OutboxItem {
  localId: string
  createdAt: string
  body: {
    type: 'income' | 'expense' | 'transfer'
    amount: number
    walletId: string
    toWalletId?: string
    categoryId?: string
    tagIds?: string[]
    note: string
    occurredOn: string
  }
}

type Listener = (items: OutboxItem[]) => void
const listeners = new Set<Listener>()

export function readOutbox(): OutboxItem[] {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as OutboxItem[]) : []
  } catch {
    return []
  }
}

function write(items: OutboxItem[]): void {
  localStorage.setItem(KEY, JSON.stringify(items))
  for (const l of listeners) l(items)
}

export function subscribeOutbox(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function enqueue(body: OutboxItem['body']): OutboxItem {
  const item: OutboxItem = { localId: crypto.randomUUID(), createdAt: new Date().toISOString(), body }
  write([...readOutbox(), item])
  return item
}

export function clearOutbox(): void {
  write([])
}

/** A failure that means "try again later" rather than "this item is bad". */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) return err.status === 0 || err.status >= 500
  return err instanceof TypeError // fetch() network failure
}

let flushing = false

/** Send queued items in order. Returns how many were saved. Bad items are dropped and counted as failed. */
export async function flushOutbox(): Promise<{ sent: number; failed: number }> {
  if (flushing || !navigator.onLine) return { sent: 0, failed: 0 }
  flushing = true
  let sent = 0
  let failed = 0
  try {
    for (const item of readOutbox()) {
      try {
        await api.post('/transactions', item.body)
        sent++
      } catch (err) {
        if (isNetworkError(err)) break
        failed++
      }
      write(readOutbox().filter((i) => i.localId !== item.localId))
    }
  } finally {
    flushing = false
  }
  return { sent, failed }
}
