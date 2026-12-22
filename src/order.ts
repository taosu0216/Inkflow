import type { Database, Statement } from './platform'

/** In the order text sorts in. */
const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/** A key that sorts after `a` and before `b`. No key ends in the lowest digit, so there is always room between two. */
export function between(a = '', b?: string): string {
  if (b !== undefined) {
    let same = 0
    while ((a[same] ?? digits[0]) === b[same]) same++
    if (same) return b.slice(0, same) + between(a.slice(same), b.slice(same))
  }
  const low = a ? digits.indexOf(a[0]) : 0
  const high = b === undefined ? digits.length : digits.indexOf(b[0])
  if (high - low > 1) return digits[Math.round((low + high) / 2)]
  return b !== undefined && b.length > 1 ? b[0] : digits[low] + between(a.slice(1))
}

export type Placed = { id: string; position: string | null }

/**
 * Gives `id` its place among `others`, which are in the order they are shown: before the one named,
 * last when `before` is null or no longer there, and first when nothing is said.
 * Only the moved row is written, and any neighbour that had no key of its own yet.
 */
export async function place(db: Database, key: (position: string, row: string) => Statement, others: Placed[], id: string, before: unknown) {
  const writes: Statement[] = []
  let last = ''
  const keys = others.map((row, index) => {
    let position = row.position
    if (!position || position <= last) {
      position = between(last, others.slice(index + 1).find(next => next.position && next.position > last)?.position ?? undefined)
      writes.push(key(position, row.id))
    }
    return last = position
  })
  const named = others.findIndex(row => row.id === before)
  const at = before === undefined ? 0 : named < 0 ? others.length : named
  writes.push(key(between(keys[at - 1], keys[at]), id))
  await db.batch(writes)
}

export const workKey = (position: string, id: string): Statement => ['UPDATE artifacts SET position=? WHERE id=?', position, id]
export const projectKey = (position: string, id: string): Statement => ['UPDATE projects SET position=? WHERE id=?', position, id]

/** The order works are listed in within a project. `a` is the table of works. */
export const workOrder = 'a.position IS NOT NULL,a.position,a.rowid DESC'
export const projectOrder = 'p.position IS NULL,p.position,p.created,p.rowid'
