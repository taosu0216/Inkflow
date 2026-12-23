/** What a live block shows from an outside answer. The room server and the editor share these rules,
 * so the preview an author approves is exactly what readers receive. Everything here is plain data. */
import type { Live } from './review.ts'

export type Cell = string | number | boolean | null
export type Shown =
  | { view: 'table'; columns: { key: string; label: string }[]; rows: Cell[][]; total: number; more?: true }
  | { view: 'value'; value: Cell; label: string }
  | { view: 'bar' | 'line'; x: string[]; series: { name: string; values: (number | null)[] }[]; total: number; dates?: true }
  | { view: 'text'; text: string }
export type Shaped = Shown | { problem: string }

/** Only reading may repeat by itself. A POST or a remote tool can be a plain query, but only a person who
 * manages the connection can say so. PUT, PATCH and DELETE change data by definition. */
export function readiness(method = 'GET', reads?: boolean): 'yes' | 'confirm' | 'never' {
  if (method === 'GET') return 'yes'
  return method === 'POST' || method === 'MCP' ? reads === true ? 'yes' : 'confirm' : 'never'
}

type Fields = Record<string, unknown>
const isObject = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value)
const cut = (text: string, limit: number) => text.length > limit ? text.slice(0, limit) + '…' : text

/** A remote tool wraps its answer in a list of messages. Take the data out of the envelope. */
export function unwrap(answer: unknown, method?: string): unknown {
  if (method !== 'MCP' || !isObject(answer)) return answer
  if (answer.structuredContent !== undefined) return answer.structuredContent
  if (!Array.isArray(answer.content)) return answer
  const text = answer.content.flatMap(part => isObject(part) && part.type === 'text' && typeof part.text === 'string' ? [part.text] : []).join('\n')
  try { return JSON.parse(text) } catch { return text }
}

export function at(data: unknown, path = ''): unknown {
  if (!path) return data
  return path.split('.').reduce<unknown>((value, key) => value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? (value as Fields)[key] : undefined, data)
}

const names = ['name', 'title', 'label', 'displayName', 'display_name', 'login', 'username', 'key', 'id']
const scalar = (value: unknown) => value === null || typeof value !== 'object'

/** One short piece of text for anything, so a nested record still fits in a cell. */
export function brief(value: unknown, limit = 1000): Cell {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'string') return cut(value, limit)
  if (Array.isArray(value)) {
    if (!value.length) return null
    if (value.length > 20) return value.length + ' 项'
    const parts = value.map(item => brief(item, 80))
    return cut(parts.filter(part => part !== null).join('、'), limit)
  }
  const item = value as Fields
  const name = names.find(key => typeof item[key] === 'string' || typeof item[key] === 'number')
  if (name) return cut(String(item[name]), limit)
  const known = Object.entries(item).filter(([, inner]) => inner !== null && scalar(inner)).slice(0, 3)
  return known.length ? cut(known.map(([key, inner]) => key + '：' + String(inner)).join('，'), limit) : null
}

export type ListFound = { path: string; length: number; records: boolean; depth: number }
const nested = 4

/** Every list in an answer, the most likely table first: records before plain values, then the shallow and long ones. */
export function lists(data: unknown): ListFound[] {
  const found: ListFound[] = []
  const visit = (value: unknown, path: string, depth: number) => {
    if (found.length >= 30) return
    if (Array.isArray(value)) {
      found.push({ path, length: value.length, records: value.length > 0 && value.slice(0, 20).every(isObject), depth })
      return
    }
    if (!isObject(value) || depth >= nested) return
    // A path is split at dots, so a key holding one cannot be addressed.
    for (const [key, inner] of Object.entries(value)) if (!key.includes('.')) visit(inner, path ? path + '.' + key : key, depth + 1)
  }
  visit(data, '', 0)
  return found.sort((a, b) => Number(b.records) - Number(a.records) || Number(b.length > 0) - Number(a.length > 0)
    || a.depth - b.depth || b.length - a.length)
}

export const pathName = (path: string) => !path ? '整个结果'
  : path.split('.').map(part => /^\d+$/.test(part) ? '第 ' + (Number(part) + 1) + ' 条' : part).join(' › ')

export type Leaf = { path: string; label: string; value: Cell; count?: true }

/** Single values an author can point at. A list also offers how many entries it has. */
export function leaves(data: unknown): Leaf[] {
  const found: Leaf[] = []
  const visit = (value: unknown, path: string, depth: number) => {
    if (found.length >= 60) return
    if (Array.isArray(value)) {
      found.push({ path, label: pathName(path) + ' 的条数', value: value.length, count: true })
      if (value.length && isObject(value[0]) && depth < nested) visit(value[0], path ? path + '.0' : '0', depth + 1)
    } else if (isObject(value)) {
      if (depth >= nested) return
      for (const [key, inner] of Object.entries(value)) if (!key.includes('.')) visit(inner, path ? path + '.' + key : key, depth + 1)
    } else found.push({ path, label: pathName(path), value: brief(value, 80) })
  }
  visit(data, '', 0)
  return found
}

export function columnsOf(rows: unknown[]) {
  const keys = new Set<string>()
  for (const row of rows.slice(0, 100)) if (isObject(row)) for (const key of Object.keys(row)) if (key) keys.add(key)
  return [...keys].slice(0, 60)
}

export function number(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !/^\s*-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?\s*$/.test(value)) return null
  return Number(value.replaceAll(',', ''))
}

const identifier = /(?:^|[_-])(?:id|uuid|sha)$|[a-z](?:Id|ID)$|^(?:id|uuid)$/
const headline = /^(?:name|title|subject|summary|label)$/i
const state = /status|state|priority|stage/i
const dated = /date|time|day|week|month|year|_at$|At$|^(?:x|period)$/

const sample = (rows: unknown[], key: string) => rows.slice(0, 20).flatMap(row => isObject(row) && row[key] !== null && row[key] !== undefined ? [row[key]] : [])

export function numericColumns(rows: unknown[]) {
  return columnsOf(rows).filter(key => {
    const values = sample(rows, key)
    return !identifier.test(key) && values.length > 0 && values.every(value => number(value) !== null)
  })
}

/** The column that names each point: a date if there is one, else a name, else any text. */
export function labelColumn(rows: unknown[]) {
  const keys = columnsOf(rows), text = keys.filter(key => sample(rows, key).some(value => typeof value === 'string' && number(value) === null))
  return text.find(key => dated.test(key)) ?? keys.find(key => dated.test(key)) ?? text.find(key => headline.test(key))
    ?? text.find(key => !identifier.test(key)) ?? text[0] ?? keys[0]
}

/** At most six columns a person would want first. Ids, links and long text stay one click away. */
export function suggestColumns(rows: unknown[]) {
  const keys = columnsOf(rows)
  const rank = (key: string) => {
    const values = sample(rows, key)
    if (headline.test(key)) return 0
    if (state.test(key)) return 1
    if (identifier.test(key)) return 5
    if (!values.length || values.some(value => !scalar(value))) return 4
    return values.some(value => typeof value === 'string' && (value.length > 80 || /^https?:/.test(value))) ? 3 : 2
  }
  const chosen = new Set(keys.map((key, order) => ({ key, order, rank: rank(key) })).sort((a, b) => a.rank - b.rank || a.order - b.order).slice(0, 6).map(item => item.key))
  return keys.filter(key => chosen.has(key))
}

export type Look = Pick<Live, 'view' | 'path' | 'fields'>

/** A first guess at how to show an answer, which the author can then change by clicking. */
export function suggest(data: unknown): Look {
  if (typeof data === 'string') return { view: 'text' }
  if (typeof data === 'number' || typeof data === 'boolean') return { view: 'value' }
  const list = lists(data).find(item => item.length > 0) ?? lists(data)[0]
  if (list) {
    const rows = at(data, list.path) as unknown[], fields = list.records ? suggestColumns(rows).map(key => ({ key })) : []
    return { view: 'table', ...list.path && { path: list.path }, ...fields.length && { fields } }
  }
  const single = leaves(data).filter(leaf => !leaf.count && typeof leaf.value === 'number')
  if (single.length === 1) return { view: 'value', ...single[0].path && { path: single[0].path } }
  return { view: 'table' }
}

// Enough for a screen. It also bounds what one reader can pull through a shared credential.
const limits = { rows: 200, columns: 20, size: 200_000, text: 20_000, bars: 60, points: 400, series: 6 }

function table(target: unknown, fields: Live['fields']): Shaped {
  const rows = Array.isArray(target) ? target : isObject(target) ? [target] : undefined
  if (!rows) return { problem: '这部分内容是单个值，不能做成表格。' }
  const records = rows.length > 0 && rows.every(isObject)
  const columns = records
    ? (fields ?? columnsOf(rows).slice(0, 12).map(key => ({ key, label: undefined }))).map(({ key, label }) => ({ key, label: label ?? key }))
    : [{ key: '', label: fields?.[0]?.label ?? '内容' }]
  if (records && fields && !columns.some(column => rows.some(row => Object.hasOwn(row as Fields, column.key)))) {
    return { problem: '返回的内容里没有设置的这些列。' }
  }
  const kept: Cell[][] = []
  let size = 0
  for (const row of rows.slice(0, limits.rows)) {
    const cells = records ? columns.map(column => brief(Object.hasOwn(row as Fields, column.key) ? (row as Fields)[column.key] : null)) : [brief(row)]
    size += JSON.stringify(cells).length
    if (size > limits.size) break
    kept.push(cells)
  }
  return { view: 'table', columns: columns.slice(0, limits.columns), rows: kept.map(row => row.slice(0, limits.columns)), total: rows.length }
}

const day = /^\d{4}-\d{2}(?:-\d{2})?(?=$|[T ])/

/** Services often list the newest first. A drawing reads from left to right, so time goes forward. */
function timeline(rows: Fields[], key: string) {
  const dates = rows.every(row => typeof row[key] === 'string' && day.test(row[key]))
  if (!dates) return { dates, rows, name: (value: unknown) => cut(String(brief(value) ?? ''), 59) }
  const midnight = rows.every(row => /^[\d-]+(?:[T ]00:00(?::00(?:\.0+)?)?(?:Z|\+00:00)?)?$/.test(String(row[key])))
  // Within one year the year only takes room from the labels.
  const oneYear = rows.every(row => String(row[key]).slice(0, 4) === String(rows[0][key]).slice(0, 4))
  const date = (value: string) => { const found = day.exec(value)![0]; return oneYear && found.length === 10 ? found.slice(5) : found }
  return {
    dates,
    rows: [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key]))),
    name: (value: unknown) => midnight ? date(String(value)) : String(value).slice(5, 16).replace('T', ' '),
  }
}

function chart(target: unknown, view: 'bar' | 'line', fields: Live['fields']): Shaped {
  if (!Array.isArray(target) || !target.length) return { problem: Array.isArray(target) ? '现在没有数据可以画图。' : '这部分内容不是列表，不能画图。' }
  if (!target.every(isObject)) return { problem: '这个列表的每一项只有一个值，请改用表格。' }
  const [first, ...others] = fields ?? []
  const x = first?.key ?? labelColumn(target)
  const series = others.length ? others : numericColumns(target).filter(key => key !== x).slice(0, limits.series).map(key => ({ key, label: undefined }))
  if (!series.length) return { problem: '这个列表里没有可以画的数字。' }
  if (!target.some(row => Object.hasOwn(row, x))) return { problem: '返回的内容里没有设置的横轴。' }
  const limit = view === 'bar' ? limits.bars : limits.points
  const ordered = timeline(target, x)
  // Over time the latest matter most. Otherwise the service's own order says which come first.
  const rows = ordered.dates ? ordered.rows.slice(-limit) : ordered.rows.slice(0, limit)
  const used = new Set<string>()
  const drawn = series.slice(0, limits.series).map(({ key, label }) => {
    let name = label ?? key
    while (used.has(name)) name += '′'
    used.add(name)
    return { name, values: rows.map(row => Object.hasOwn(row, key) ? number(row[key]) : null) }
  })
  if (!drawn.some(item => item.values.some(value => value !== null))) return { problem: '这几列现在没有数字。' }
  return { view, x: rows.map(row => ordered.name(row[x]) || '—'), series: drawn, total: target.length, ...ordered.dates && { dates: true as const } }
}

function words(target: unknown): string {
  if (typeof target === 'string') return target
  if (Array.isArray(target)) return target.slice(0, limits.rows).map(item => isObject(item)
    ? Object.entries(item).filter(([, value]) => value !== null && scalar(value)).slice(0, 6).map(([key, value]) => key + '：' + cut(String(value), 200)).join('，')
    : String(brief(item) ?? '')).join('\n')
  if (isObject(target)) return Object.entries(target).map(([key, value]) => key + '：' + String(brief(value) ?? '')).join('\n')
  return String(target ?? '')
}

export function shape(data: unknown, block: Look): Shaped {
  const target = at(data, block.path)
  if (target === undefined) return { problem: '返回的内容里找不到设置要显示的那一部分。' }
  switch (block.view) {
    case 'table': return table(target, block.fields)
    case 'bar': case 'line': return chart(target, block.view, block.fields)
    case 'text': return { view: 'text', text: cut(words(target), limits.text) }
    case 'value': {
      if (isObject(target)) return { problem: '这部分是一组内容，不是单个值。' }
      const value = Array.isArray(target) ? target.length : brief(target, 200)
      return { view: 'value', value, label: block.fields?.[0]?.label ?? (Array.isArray(target) ? '条数' : '') }
    }
  }
}

/** Tells a page whether the answer was shaped by the settings it is showing, or by an older copy. */
export function signature({ connection, input, view, path, fields }: Live) {
  const stable = (value: unknown): string => Array.isArray(value) ? '[' + value.map(stable).join() + ']'
    : isObject(value) ? '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join() + '}'
    : JSON.stringify(value) ?? ''
  let hash = 0x811c9dc5
  for (const char of stable([connection, input, view, path ?? '', fields ?? []])) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0
  return hash.toString(36)
}
