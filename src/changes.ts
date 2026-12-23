import { calendarLine, type CalendarBlock, type CalendarItem } from './calendar.ts'

type Fields = Record<string, any>
export type BlockChange = { index: number; before: unknown[]; after: unknown[]; at: number }

// An author rarely writes choice IDs. A generated one must not make an untouched paragraph look edited.
const plain = (value: unknown) => JSON.stringify(value, (key, item) => key === 'choice' ? { ...item, id: undefined } : item)

/** A table of every pair above this size takes too much memory for a Worker. */
const largest = 4_000_000
type Pair = [number, number]

/** The longest set of pairs whose second places also keep their order. */
function inOrder(pairs: Pair[]) {
  const ends: number[] = [], before: number[] = []
  pairs.forEach(([, j], index) => {
    let low = 0, high = ends.length
    while (low < high) { const middle = low + high >> 1; if (pairs[ends[middle]][1] < j) low = middle + 1; else high = middle }
    before[index] = low ? ends[low - 1] : -1
    ends[low] = index
  })
  const found: Pair[] = []
  for (let index = ends.at(-1) ?? -1; index >= 0; index = before[index]) found.push(pairs[index])
  return found.reverse()
}

/** Blocks that appear once on each side. They hold two long copies together without comparing every pair. */
function anchors(from: string[], to: string[], i: number, n: number, j: number, m: number) {
  const seen = new Map<string, { count: number; other: number; at: number }>()
  for (let k = i; k < n; k++) seen.set(from[k], { count: (seen.get(from[k])?.count ?? 0) + 1, other: 0, at: -1 })
  for (let k = j; k < m; k++) { const item = seen.get(to[k]); if (item) { item.other++; item.at = k } }
  const pairs: Pair[] = []
  for (let k = i; k < n; k++) { const item = seen.get(from[k])!; if (item.count === 1 && item.other === 1) pairs.push([k, item.at]) }
  return inOrder(pairs)
}

function exact(from: string[], to: string[], i: number, n: number, j: number, m: number, found: Pair[]) {
  const width = m - j + 1, common = new Uint32Array((n - i + 1) * width)
  const top = i * width + j, at = (a: number, b: number) => a * width + b - top
  for (let a = n - 1; a >= i; a--) for (let b = m - 1; b >= j; b--) {
    common[at(a, b)] = from[a] === to[b] ? common[at(a + 1, b + 1)] + 1 : Math.max(common[at(a + 1, b)], common[at(a, b + 1)])
  }
  while (i < n && j < m) {
    if (from[i] === to[j]) found.push([i++, j++])
    else if (common[at(i + 1, j)] >= common[at(i, j + 1)]) i++
    else j++
  }
}

/** Equal blocks that keep their order, collected in reading order. */
function match(from: string[], to: string[], i: number, n: number, j: number, m: number, found: Pair[]) {
  while (i < n && j < m && from[i] === to[j]) found.push([i++, j++])
  let tail = 0
  while (i < n - tail && j < m - tail && from[n - tail - 1] === to[m - tail - 1]) tail++
  const a = n - tail, b = m - tail
  if ((a - i + 1) * (b - j + 1) <= largest) exact(from, to, i, a, j, b, found)
  else {
    // Without an anchor the whole stretch is reported as one change.
    const held = anchors(from, to, i, a, j, b)
    for (const [x, y] of held) { match(from, to, i, x, j, y, found); found.push([x, y]); i = x + 1; j = y + 1 }
    if (held.length) match(from, to, i, a, j, b, found)
  }
  for (let k = tail; k > 0; k--) found.push([n - k, m - k])
}

/** Runs of blocks that differ, in reading order. `index` counts in the old list and `at` in the new one. */
export function blockRuns(before: unknown[], after: unknown[]): BlockChange[] {
  const from = before.map(plain), to = after.map(plain), found: Pair[] = []
  match(from, to, 0, from.length, 0, to.length, found)
  found.push([from.length, to.length])
  const runs: BlockChange[] = []
  let index = 0, at = 0
  for (const [i, j] of found) {
    if (i > index || j > at) runs.push({ index, at, before: before.slice(index, i), after: after.slice(at, j) })
    index = i + 1
    at = j + 1
  }
  return runs
}

const words = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value)
  ? value.map(run => run?.break ? ' ' : run?.mention ? '@' + run.mention.name : run?.work ? '《' + run.work.title + '》' : run?.date ? run.date : run?.cite ? '［' + run.cite.title + '］' : run?.choice ? '〔' + (run.choice.answer ?? '待选：' + run.choice.options.join('/')) + '〕' : run?.text ?? '').join('') : ''
/** One line that names a block, short enough to scan. */
export function blockLine(block: Fields): string {
  if (block.type === 'stats') return ((block.title ? block.title + '：' : '') + (block.items as Fields[]).map(item => item.label + ' ' + item.value + (item.unit ?? '') + (item.change ? '（' + item.change + '）' : '')).join('，')).slice(0, 200)
  if (block.type === 'calendar') return ('日历（' + block.items.length + ' 件）' + (block.items as CalendarItem[]).slice(0, 3).map(item => item.text).join('、')).slice(0, 200)
  const rows = block.type === 'table' ? (block.rows as unknown[][]).slice(0, 3).map(row => row.map(cell => words((cell as Fields)?.text ?? cell)).join(' | ')).join(' / ') : ''
  const text = words(block.text) || words(block.question) || block.claim || block.title || block.alt || block.name || rows || (block.blocks as Fields[] | undefined)?.map(blockLine).join(' ') || ''
  const mark = block.type === 'task' ? (block.checked ? '[x] ' : '[ ] ') : ''
  return (mark + String(text)).replace(/\s+/g, ' ').trim().slice(0, 200) || '（' + block.type + '）'
}

export type Named = { id?: string; name: string; excerpt: string; done?: boolean }
/** Every person named in a document, with the block around the name. */
export function namesIn(composition: unknown): Named[] {
  const found: Named[] = []
  const visit = (value: unknown, block?: Fields) => {
    if (Array.isArray(value)) return value.forEach(item => visit(item, block))
    if (!value || typeof value !== 'object') return
    const item = value as Fields
    // A todo on a calendar names its person like a line of text does.
    if (item.type === 'calendar') return (item as CalendarBlock).items.forEach(todo => {
      if (todo.who) found.push({ id: todo.who.id, name: todo.who.name, excerpt: ('日历：' + calendarLine(todo)).slice(0, 200), done: todo.done })
    })
    if (item.mention) found.push({ id: item.mention.id, name: item.mention.name, excerpt: block ? blockLine(block) : '' })
    else Object.values(item).forEach(child => visit(child, typeof item.type === 'string' && item.text !== undefined ? item : block))
  }
  visit((composition as Fields).blocks)
  return found
}
/** Lines where a person called the assistant from inside the document. A finished todo asks for nothing. */
export const askedIn = (composition: unknown) => [...new Set(namesIn(composition).filter(item => item.id === 'agent' && !item.done).map(item => item.excerpt))]

/** A calendar is compared todo by todo. Its one-line name would not say what moved. */
function calendarChange(before: CalendarBlock, after: CalendarBlock): Fields {
  const old = new Map(before.items.map(item => [item.id, calendarLine(item, true)])), now = new Map(after.items.map(item => [item.id, calendarLine(item, true)]))
  const added = [...now].filter(([id]) => !old.has(id)).map(([, line]) => line), removed = [...old].filter(([id]) => !now.has(id)).map(([, line]) => line)
  const changed = [...now].filter(([id, line]) => old.has(id) && old.get(id) !== line).map(([id, line]) => ({ before: old.get(id), after: line }))
  return { calendar: after.id, ...before.span !== after.span && { span: after.span }, ...added.length && { added }, ...removed.length && { removed }, ...changed.length && { changed } }
}

/** What people changed since an agent last saved, without sending both copies. */
export function describeChanges(before: unknown, after: unknown): Fields[] {
  const a = before as Fields, b = after as Fields, found: Fields[] = []
  for (const name of ['title', 'theme']) if (a[name] !== b[name]) found.push({ changed: name, before: a[name] ?? null, after: b[name] ?? null })
  if (a.blocks && b.blocks) for (const run of blockRuns(a.blocks, b.blocks)) {
    let old = run.before as Fields[], now = run.after as Fields[]
    for (const block of [...now]) {
      const earlier = block.type === 'calendar' && old.find(item => item.type === 'calendar' && item.id === block.id)
      if (!earlier) continue
      found.push({ block: run.at + (run.after as Fields[]).indexOf(block), ...calendarChange(earlier as CalendarBlock, block as CalendarBlock) })
      old = old.filter(item => item !== earlier)
      now = now.filter(item => item !== block)
    }
    if (old.length || now.length) found.push({ block: run.at, ...(old.length && { before: old.map(blockLine) }), ...(now.length && { after: now.map(blockLine) }) })
  }
  if (a.shapes && b.shapes) {
    const old = new Map<string, Fields>(a.shapes.map((shape: Fields) => [shape.id, shape])), now = new Map<string, Fields>(b.shapes.map((shape: Fields) => [shape.id, shape]))
    for (const [id, shape] of old) if (!now.has(id)) found.push({ shape: id, removed: shape.text || shape.type })
    for (const [id, shape] of now) {
      const prior = old.get(id)
      if (!prior) { found.push({ shape: id, added: shape.text || shape.type, type: shape.type }); continue }
      const edited = [...new Set([...Object.keys(prior), ...Object.keys(shape)])].filter(key => JSON.stringify(prior[key]) !== JSON.stringify(shape[key]))
      if (edited.length) found.push({ shape: id, before: Object.fromEntries(edited.map(key => [key, prior[key] ?? null])), after: Object.fromEntries(edited.map(key => [key, shape[key] ?? null])) })
    }
  }
  return found
}
