import { blockRuns } from '../../src/changes'
import { linesOf } from '../../src/mcp/readable'

export type Block = Record<string, any>
/** One block that was changed, put in (`before` missing) or taken out (`after` missing). */
export type Unit = { before?: Block; after?: Block; /** The heading it stands under. */ under: string }
export type Piece = { same: Block } | { unit: Unit }
/** Words of a line, each kept, taken out or put in. */
export type Words = { text: string; mark?: 'out' | 'in' }[]

const cutter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : undefined
const tokens = (text: string) => cutter ? Array.from(cutter.segment(text), part => part.segment) : text.match(/[\p{Script=Han}]|[^\s\p{Script=Han}]+|\s+/gu) ?? []

/** How much two texts share, from 0 to 1. */
function alike(a: string, b: string) {
  if (a === b) return 1
  const held = new Map<string, number>(), from = tokens(a).filter(word => word.trim()), to = tokens(b).filter(word => word.trim())
  for (const word of from) held.set(word, (held.get(word) ?? 0) + word.length)
  let common = 0
  for (const word of to) { const left = held.get(word) ?? 0; if (left) { common += word.length; held.set(word, left - word.length) } }
  const all = from.join('').length + to.join('').length
  return all ? 2 * common / all : 0
}
const near = .34

/** Which old block became which new one. Blocks without a partner were taken out or put in. */
function pair(before: Block[], after: Block[]): [Block | undefined, Block | undefined][] {
  if (before.length === 1 && after.length === 1) return [[before[0], after[0]]]
  const n = before.length, m = after.length
  if (n * m > 6000) return Array.from({ length: Math.max(n, m) }, (_, index) => [before[index], after[index]])
  const from = before.map(block => linesOf(block).join('\n')), to = after.map(block => linesOf(block).join('\n'))
  const score = (i: number, j: number) => {
    const same = before[i].type === after[j].type, shared = !from[i] && !to[j] ? .5 : alike(from[i], to[j])
    return shared >= near || same && before[i].id && before[i].id === after[j].id ? shared + (same ? .1 : 0) + .01 : 0
  }
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), scores = before.map((_, i) => after.map((_, j) => score(i, j)))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], scores[i][j] ? scores[i][j] + best[i + 1][j + 1] : 0)
  const found: [Block | undefined, Block | undefined][] = []
  let i = 0, j = 0
  while (i < n || j < m) {
    if (i < n && j < m && scores[i][j] && best[i][j] === scores[i][j] + best[i + 1][j + 1]) found.push([before[i++], after[j++]])
    else if (i < n && (j === m || best[i][j] === best[i + 1][j])) found.push([before[i++], undefined])
    else found.push([undefined, after[j++]])
  }
  return found
}

export function compare(before: Block[], after: Block[]): Piece[] {
  const pieces: Piece[] = []
  let at = 0, under = ''
  const pass = (block: Block) => { if (block.type === 'heading') under = linesOf(block).join(' '); return block }
  for (const run of blockRuns(before, after)) {
    for (; at < run.at; at++) pieces.push({ same: pass(after[at]) })
    for (const [old, now] of pair(run.before as Block[], run.after as Block[])) {
      const place = under
      if (now) pass(now)
      pieces.push({ unit: { ...old && { before: old }, ...now && { after: now }, under: place } })
    }
    at += run.after.length
  }
  for (; at < after.length; at++) pieces.push({ same: after[at] })
  return pieces
}

const held = (unit: Unit, undone: ReadonlySet<Unit>) => undone.has(unit) ? unit.before : unit.after
/** Where each piece stands in the document as it is now. Undefined where somebody has changed it since. */
function places(pieces: Piece[], undone: ReadonlySet<Unit>, now: Block[]) {
  const line = pieces.flatMap(piece => 'same' in piece ? [piece.same] : held(piece.unit, undone) ?? []), at: (number | undefined)[] = []
  let index = 0, to = 0
  for (const run of [...blockRuns(line, now), { index: line.length, at: now.length, before: [], after: [] }]) {
    while (index < run.index) { at[index++] = to++ }
    for (let k = 0; k < run.before.length; k++) at[index++] = undefined
    to = run.at + run.after.length
  }
  const found = new Map<Unit, { index: number; count: 0 | 1; exact: boolean }>()
  let next = 0
  for (const piece of pieces) {
    if ('same' in piece) { next++; continue }
    if (held(piece.unit, undone)) { const place = at[next++]; if (place !== undefined) found.set(piece.unit, { index: place, count: 1, exact: true }); continue }
    // Nothing of it is on the page, so its place is told by what stands around it.
    const left = next ? at[next - 1] : -1, right = next < line.length ? at[next] : now.length
    if (left !== undefined) found.set(piece.unit, { index: left + 1, count: 0, exact: right === left + 1 })
    else if (right !== undefined) found.set(piece.unit, { index: right, count: 0, exact: false })
  }
  return found
}

/** Which changes were already taken back, as far as the page shows. */
export function alreadyUndone(pieces: Piece[], now: Block[]) {
  const units = pieces.flatMap(piece => 'unit' in piece ? [piece.unit] : []), first = places(pieces, new Set(), now)
  const missing = units.filter(unit => !first.get(unit)?.exact)
  if (!missing.length) return new Set<Unit>()
  const second = places(pieces, new Set(missing), now)
  return new Set(missing.filter(unit => second.get(unit)?.exact))
}

/** The edit that takes one change back, or puts it in again. */
export function turn(pieces: Piece[], undone: ReadonlySet<Unit>, unit: Unit, now: Block[]) {
  const place = places(pieces, undone, now).get(unit), other = undone.has(unit) ? unit.after : unit.before
  return place && { op: 'splice' as const, index: place.index, deleteCount: place.count, blocks: other ? [other] : [] }
}
export const movable = (pieces: Piece[], undone: ReadonlySet<Unit>, now: Block[]) => new Set(places(pieces, undone, now).keys())

/** Two versions of one line, word by word. Lines with little in common are not mixed. */
function line(before: string, after: string): Words[] {
  if (alike(before, after) < near) return [[{ text: before, mark: 'out' }], [{ text: after, mark: 'in' }]]
  const from = tokens(before), to = tokens(after), words: Words = []
  let at = 0
  for (const run of blockRuns(from, to)) {
    if (run.at > at) words.push({ text: to.slice(at, run.at).join('') })
    if (run.before.length) words.push({ text: run.before.join(''), mark: 'out' })
    if (run.after.length) words.push({ text: run.after.join(''), mark: 'in' })
    at = run.at + run.after.length
  }
  if (at < to.length) words.push({ text: to.slice(at).join('') })
  return [words]
}
/** What to show for a changed block. Empty when its words are the same and only its looks changed. */
export function spell({ before, after }: Unit): Words[] {
  const from = before ? linesOf(before) : [], to = after ? linesOf(after) : []
  return blockRuns(from, to).flatMap(run => {
    const old = run.before as string[], now = run.after as string[]
    if (old.length === now.length) return old.flatMap((text, index) => line(text, now[index]))
    return [...old.map((text): Words => [{ text, mark: 'out' }]), ...now.map((text): Words => [{ text, mark: 'in' }])]
  })
}
