type Fields = Record<string, any>
export type BlockChange = { index: number; before: unknown[]; after: unknown[]; at: number }

// An author rarely writes choice IDs. A generated one must not make an untouched paragraph look edited.
const plain = (value: unknown) => JSON.stringify(value, (key, item) => key === 'choice' ? { ...item, id: undefined } : item)

/** Runs of blocks that differ, in reading order. `index` counts in the old list and `at` in the new one. */
export function blockRuns(before: unknown[], after: unknown[]): BlockChange[] {
  const from = before.map(plain), to = after.map(plain)
  const width = to.length + 1, common = new Uint32Array((from.length + 1) * width)
  for (let i = from.length - 1; i >= 0; i--) for (let j = to.length - 1; j >= 0; j--) {
    common[i * width + j] = from[i] === to[j] ? common[(i + 1) * width + j + 1] + 1
      : Math.max(common[(i + 1) * width + j], common[i * width + j + 1])
  }
  const runs: BlockChange[] = []
  for (let i = 0, j = 0; i < from.length || j < to.length;) {
    if (i < from.length && j < to.length && from[i] === to[j]) { i++; j++; continue }
    const index = i, start = j
    while (i < from.length || j < to.length) {
      if (i < from.length && j < to.length && from[i] === to[j]) break
      if (j === to.length || i < from.length && common[(i + 1) * width + j] >= common[i * width + j + 1]) i++
      else j++
    }
    runs.push({ index, at: start, before: before.slice(index, i), after: after.slice(start, j) })
  }
  return runs
}

const words = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value)
  ? value.map(run => run?.break ? ' ' : run?.mention ? '@' + run.mention.name : run?.date ? run.date : run?.choice ? '〔' + (run.choice.answer ?? '待选：' + run.choice.options.join('/')) + '〕' : run?.text ?? '').join('') : ''
/** One line that names a block, short enough to scan. */
export function blockLine(block: Fields): string {
  const rows = block.type === 'table' ? (block.rows as unknown[][]).slice(0, 3).map(row => row.map(cell => words((cell as Fields)?.text ?? cell)).join(' | ')).join(' / ') : ''
  const text = words(block.text) || block.question || block.claim || block.title || block.alt || block.name || rows || (block.blocks as Fields[] | undefined)?.map(blockLine).join(' ') || ''
  const mark = block.type === 'task' ? (block.checked ? '[x] ' : '[ ] ') : ''
  return (mark + String(text)).replace(/\s+/g, ' ').trim().slice(0, 200) || '（' + block.type + '）'
}

export type Named = { id?: string; name: string; excerpt: string }
/** Every person named in a document, with the block around the name. */
export function namesIn(composition: unknown): Named[] {
  const found: Named[] = []
  const visit = (value: unknown, block?: Fields) => {
    if (Array.isArray(value)) return value.forEach(item => visit(item, block))
    if (!value || typeof value !== 'object') return
    const item = value as Fields
    if (item.mention) found.push({ id: item.mention.id, name: item.mention.name, excerpt: block ? blockLine(block) : '' })
    else Object.values(item).forEach(child => visit(child, typeof item.type === 'string' && item.text !== undefined ? item : block))
  }
  visit((composition as Fields).blocks)
  return found
}
/** Lines where a person called the assistant from inside the document. */
export const askedIn = (composition: unknown) => [...new Set(namesIn(composition).filter(item => item.id === 'agent').map(item => item.excerpt))]

/** What people changed since an agent last saved, without sending both copies. */
export function describeChanges(before: unknown, after: unknown): Fields[] {
  const a = before as Fields, b = after as Fields, found: Fields[] = []
  for (const name of ['title', 'theme']) if (a[name] !== b[name]) found.push({ changed: name, before: a[name] ?? null, after: b[name] ?? null })
  if (a.blocks && b.blocks) for (const run of blockRuns(a.blocks, b.blocks)) {
    found.push({ block: run.at, ...(run.before.length && { before: run.before.map(item => blockLine(item as Fields)) }), ...(run.after.length && { after: run.after.map(item => blockLine(item as Fields)) }) })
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
