import { ContentError } from './errors.ts'
import { transcriptLimits, type Line } from './transcript.ts'

/** Blocks a person decides on, and the evidence beside them. Each is one element holding one JSON value,
 * so two editors never see half of a replaced list. Decisions live in the room's feedback, not here. */
export type Picture = { label?: string; image?: string; html?: string; text?: string }
export type Option = Picture & { id: string; label: string; note?: string }
export type Gallery = { type: 'gallery'; id: string; question: string; options: Option[]; recommend?: string; height?: number }
export type Check = {
  type: 'check'; id: string; claim: string; by: 'person' | 'agent' | 'gap'
  /** A gallery whose chosen option is the approved design. */
  design?: string
  before?: Picture; after?: Picture; evidence?: string; reason?: string; height?: number
}
export type Cell = string | number | boolean | null
export type Column = {
  id: string; label: string; type: 'text' | 'number' | 'select' | 'date' | 'check' | 'link'
  options?: string[]; editable?: boolean; total?: 'sum' | 'average' | 'min' | 'max' | 'count'
}
export type Records = { type: 'records'; id: string; title?: string; columns: Column[]; rows: ({ id: string } & Record<string, Cell>)[]; source?: string }
export type Chart = {
  type: 'chart'; id: string; title?: string; form: 'line' | 'bar'; x: string[]
  series: { name: string; values: (number | null)[] }[]; unit?: string; note?: string; source?: string
}
export type Image = { type: 'image'; src: string; alt: string; caption?: string; width?: number }
export type Notes = { type: 'notes'; text: string }
/** Anything a person attaches. The page shows what it can and offers the rest as a download. */
export type Attachment = { type: 'file'; src: string; name: string; size: number; caption?: string; folded?: boolean
  /** What is said in a recording, in order. */
  transcript?: Line[] }
/** A few numbers worth a glance. `change` is written as it should read, such as +6% or -3. */
export type Stat = { id: string; label: string; value: string | number; unit?: string; change?: string; good?: 'up' | 'down'; note?: string; trend?: number[] }
export type Stats = { type: 'stats'; id: string; title?: string; items: Stat[]; source?: string }
/** An answer from an outside service, asked again for each viewer. The block fixes the question, so a viewer cannot change it. */
export type Live = {
  type: 'live'; id: string; connection: string; input: Record<string, unknown>; title?: string
  view: 'table' | 'value' | 'bar' | 'line' | 'text'
  /** Dotted path to the part of the answer to show. Empty means all of it. */
  path?: string
  /** Which fields to show, in order. For a drawing the first names the points. */
  fields?: { key: string; label?: string }[]
  /** Seconds between reloads while someone is looking. */
  every?: number
}
export type ReviewBlock = Gallery | Check | Records | Chart | Image | Notes | Attachment | Live | Stats
export const reviewTypes = ['gallery', 'check', 'records', 'chart', 'image', 'notes', 'file', 'live', 'stats'] as const
export type ReviewType = typeof reviewTypes[number]
export const isReviewType = (type: unknown): type is ReviewType => reviewTypes.some(name => name === type)

type Fields = Record<string, unknown>
const shown = (value: unknown) => value === undefined ? '现在没有填写' : '收到 ' + String(JSON.stringify(value)).slice(0, 60)
function check(value: unknown, message: string): asserts value { if (!value) throw new ContentError(message) }
function fields(value: unknown, name: string): Fields {
  check(value && typeof value === 'object' && !Array.isArray(value), name + ' 请填写 JSON 对象，' + shown(value) + '。')
  return value as Fields
}
function only(item: Fields, ...allowed: string[]) {
  const extra = Object.keys(item).find(key => !allowed.includes(key))
  check(extra === undefined, '无法识别字段 ' + extra + '。可用字段有 ' + allowed.join('、') + '。')
}
function words(value: unknown, name: string, limit: number) {
  check(typeof value === 'string' && value.trim() && value.length <= limit, name + ' 请填写 1 至 ' + limit + ' 个字，' + shown(value) + '。')
  return value
}
const optional = (item: Fields, name: string, limit: number) => item[name] === undefined ? {} : { [name]: words(item[name], name, limit) }
/** A field people fill in on the page may still be empty. Reading such a block and writing it back has to work. */
const unfinished = (value: unknown, name: string, limit: number) => value === '' ? '' : words(value, name, limit)
const started = (item: Fields, name: string, limit: number) => item[name] === undefined ? {} : { [name]: unfinished(item[name], name, limit) }
const reference = /^[a-z0-9][a-z0-9_-]{0,39}$/i
export const isReference = (value: unknown): value is string => typeof value === 'string' && reference.test(value) && !Object.hasOwn(Object.prototype, value)
function name(value: unknown, field: string) {
  check(isReference(value), field + ' 请用 1 至 40 个字母、数字、横线或下划线，以字母或数字开头，' + shown(value) + '。它用来记住别人的选择，改内容时不要换。')
  return value
}
function many(value: unknown, field: string, min: number, max: number) {
  check(Array.isArray(value) && value.length >= min && value.length <= max, field + ' 请填写 ' + min + ' 至 ' + max + ' 项。')
  return value as unknown[]
}
function distinct(values: string[], field: string) { check(new Set(values).size === values.length, field + ' 不能重复。') }
const height = (item: Fields) => {
  if (item.height === undefined) return {}
  check(Number.isInteger(item.height) && Number(item.height) >= 80 && Number(item.height) <= 1600, 'height 请填写 80 至 1600 之间的整数。')
  return { height: Number(item.height) }
}

export const assetPattern = /^asset:([a-f0-9]{64})\.(png|jpg|webp|gif)$/
/** Every kind of file that can be stored. txt is any plain text, whatever its name says. bin is only ever downloaded. */
export const filePattern = /^asset:([a-f0-9]{64})\.(png|jpg|webp|gif|mp4|webm|mov|mp3|m4a|wav|ogg|pdf|txt|bin)$/
/** A picture is stored with the work, or is small enough to travel inside it. Remote addresses would report readers to a third party. */
function source(value: unknown, field: string) {
  check(typeof value === 'string' && (assetPattern.test(value) || /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(value) && value.length <= 200_000),
    field + ' 请填写图片。用命令行上传时可以写本地路径，用接口时先上传图片，再填返回的 asset 地址。')
  return value
}

function picture(value: unknown, field: string, required: boolean): Picture {
  const item = fields(value, field)
  only(item, 'label', 'image', 'html', 'text', ...(required ? ['id', 'note'] : []))
  const filled = (key: string) => item[key] !== undefined
  // An option of a comparison has a note for its words. In a check, words may stand beside the picture or page.
  if (required) check(['image', 'html', 'text'].filter(filled).length === 1, field + ' 请在 image、html、text 里选填一种。')
  else check(['image', 'html', 'text'].some(filled) && !(filled('image') && filled('html')), field + ' 请填写 image、html 或 text。image 和 html 只能选一种，text 可以和它们一起写。')
  return {
    // An option of a comparison reads its own label, which may still be empty.
    ...!required && optional(item, 'label', 200), ...started(item, 'text', 2000), ...optional(item, 'html', 60_000),
    ...item.image === undefined ? {} : { image: source(item.image, field + '.image') },
  }
}

/** A calendar day that exists. */
export const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().startsWith(value)

const cellTypes = ['text', 'number', 'select', 'date', 'check', 'link'], totals = ['sum', 'average', 'min', 'max', 'count']
/** Why a value does not fit its column. The editor, the import and the room share this rule. */
export function cellProblem(column: Column, value: unknown): string | undefined {
  if (value === null) return
  switch (column.type) {
    case 'number': return typeof value === 'number' && Number.isFinite(value) ? undefined : '请填写数字'
    case 'check': return typeof value === 'boolean' ? undefined : '请填写 true 或 false'
    case 'select': return typeof value === 'string' && column.options!.includes(value) ? undefined : '可用 ' + column.options!.join('、')
    case 'date': return isDay(value) ? undefined : '请写成 2026-01-31'
    case 'link': return typeof value === 'string' && value.length <= 500 && /^https?:\/\/[^\s]+$/.test(value) ? undefined : '请填写 http 或 https 网址'
    default: return typeof value === 'string' && value.length <= 500 ? undefined : '请填写不超过 500 个字的文字'
  }
}

function readColumn(value: unknown, index: number): Column {
  const field = 'columns[' + index + ']', item = fields(value, field)
  only(item, 'id', 'label', 'type', 'options', 'editable', 'total')
  const type = item.type ?? 'text'
  check(cellTypes.includes(String(type)), field + '.type 可用 ' + cellTypes.join('、') + '。')
  check(item.id !== 'id', field + '.id 不能叫 id，这个名字留给行编号。')
  check(item.editable === undefined || typeof item.editable === 'boolean', field + '.editable 请填写 true 或 false。')
  check(item.total === undefined || totals.includes(String(item.total)), field + '.total 可用 ' + totals.join('、') + '。')
  check(item.total === undefined || item.total === 'count' || type === 'number', field + ' 只有数字列可以用 ' + item.total + '。')
  check((type === 'select') === (item.options !== undefined), field + ' 单选列要填写 options，其他列不用填。')
  const options = item.options === undefined ? undefined : many(item.options, field + '.options', 0, 30).map(option => words(option, field + '.options', 60))
  if (options) distinct(options, field + '.options')
  return {
    id: name(item.id, field + '.id'), label: unfinished(item.label ?? item.id, field + '.label', 60), type: type as Column['type'],
    ...options && { options }, ...item.editable === true && { editable: true }, ...item.total !== undefined && { total: item.total as Column['total'] },
  }
}

const sourceName = (item: Fields) => item.source === undefined ? {} : { source: name(item.source, 'source') }

function transcript(value: unknown, src: unknown): Line[] {
  check(/\.(?:mp4|webm|mov|mp3|m4a|wav|ogg)$/.test(String(src)), 'transcript 只用于录音和视频。')
  const lines = many(value, 'transcript', 1, transcriptLimits.lines).map((entry, index): Line => {
    const field = 'transcript[' + index + ']', item = fields(entry, field)
    only(item, 'at', 'who', 'text')
    check(typeof item.at === 'number' && item.at >= 0 && item.at < 360_000, field + '.at 请填写这句话开始的秒数，' + shown(item.at) + '。')
    return { at: item.at, text: words(item.text, field + '.text', 5000), ...optional(item, 'who', 60) }
  })
  check(lines.every((line, index) => !index || line.at >= lines[index - 1].at), 'transcript 请按时间先后排列。')
  check(lines.reduce((sum, line) => sum + line.text.length, 0) <= transcriptLimits.words, 'transcript 合计最多 ' + transcriptLimits.words / 10_000 + ' 万字。')
  return lines
}

export function readReviewBlock(input: Fields): ReviewBlock {
  const type = input.type as ReviewType
  if (type === 'gallery') {
    only(input, 'type', 'id', 'question', 'options', 'recommend', 'height')
    const options = many(input.options, 'options', 1, 8).map((value, index) => {
      const field = 'options[' + index + ']', item = fields(value, field)
      return { id: name(item.id, field + '.id'), ...picture(item, field, true), label: unfinished(item.label, field + '.label', 200), ...optional(item, 'note', 2000) }
    })
    distinct(options.map(option => option.id), '方案的 id')
    check(input.recommend === undefined || options.some(option => option.id === input.recommend), 'recommend 请填写其中一个方案的 id。')
    return { type, id: name(input.id, 'id'), question: unfinished(input.question, 'question', 200), options,
      ...input.recommend === undefined ? {} : { recommend: String(input.recommend) }, ...height(input) }
  }
  if (type === 'check') {
    only(input, 'type', 'id', 'claim', 'by', 'design', 'before', 'after', 'evidence', 'reason', 'height')
    const by = input.by ?? 'person'
    check(by === 'person' || by === 'agent' || by === 'gap', 'by 可用 person（请人判断）、agent（助手已验证）、gap（没有验证）。')
    check(by !== 'agent' || input.evidence !== undefined || input.after !== undefined, '助手已验证的项目要附上 evidence 或 after，让人能核对。')
    check(by !== 'gap' || input.reason !== undefined, '没有验证的项目请用 reason 说明原因。')
    check(input.design === undefined || input.before === undefined, 'design 和 before 请选填一种。')
    return { type, id: name(input.id, 'id'), claim: unfinished(input.claim, 'claim', 300), by,
      ...input.design === undefined ? {} : { design: name(input.design, 'design') },
      ...input.before === undefined ? {} : { before: picture(input.before, 'before', false) },
      ...input.after === undefined ? {} : { after: picture(input.after, 'after', false) },
      ...started(input, 'evidence', 20_000), ...started(input, 'reason', 400), ...height(input) }
  }
  if (type === 'records') {
    only(input, 'type', 'id', 'title', 'columns', 'rows', 'source')
    const columns = many(input.columns, 'columns', 1, 20).map(readColumn)
    distinct(columns.map(column => column.id), '列的 id')
    const rows = many(input.rows ?? [], 'rows', 0, 500).map((value, index) => {
      const field = 'rows[' + index + ']', item = fields(value, field), row: Records['rows'][number] = { id: name(item.id, field + '.id') }
      only(item, 'id', ...columns.map(column => column.id))
      for (const column of columns) {
        if (item[column.id] === undefined || item[column.id] === null) continue
        const problem = cellProblem(column, item[column.id])
        check(!problem, field + '.' + column.id + ' ' + problem + '，' + shown(item[column.id]) + '。')
        row[column.id] = item[column.id] as Cell
      }
      return row
    })
    distinct(rows.map(row => row.id), '行的 id')
    return { type, id: name(input.id, 'id'), ...optional(input, 'title', 120), columns, rows, ...sourceName(input) }
  }
  if (type === 'chart') {
    only(input, 'type', 'id', 'title', 'form', 'x', 'series', 'unit', 'note', 'source')
    const form = input.form ?? 'line'
    check(form === 'line' || form === 'bar', 'form 可用 line（随时间变化）、bar（比较大小）。')
    const x = many(input.x, 'x', 1, 400).map(value => unfinished(typeof value === 'number' ? String(value) : value, 'x', 60))
    const series = many(input.series, 'series', 1, 6).map((value, index) => {
      const field = 'series[' + index + ']', item = fields(value, field)
      only(item, 'name', 'values')
      const values = many(item.values, field + '.values', x.length, x.length)
      check(values.every(number => number === null || typeof number === 'number' && Number.isFinite(number)), field + '.values 请填写数字，缺数据的位置写 null。')
      return { name: unfinished(item.name, field + '.name', 60), values: values as (number | null)[] }
    })
    distinct(series.map(item => item.name).filter(Boolean), '系列名称')
    return { type, id: name(input.id, 'id'), ...optional(input, 'title', 120), form, x, series, ...optional(input, 'unit', 20), ...optional(input, 'note', 400), ...sourceName(input) }
  }
  if (type === 'image') {
    only(input, 'type', 'src', 'alt', 'caption', 'width')
    check(input.width === undefined || Number.isInteger(input.width) && Number(input.width) >= 80 && Number(input.width) <= 2400, 'width 请填写 80 至 2400 之间的整数。')
    return { type, src: source(input.src, 'src'), alt: words(input.alt, 'alt', 300), ...optional(input, 'caption', 300), ...input.width === undefined ? {} : { width: Number(input.width) } }
  }
  if (type === 'file') {
    only(input, 'type', 'src', 'name', 'size', 'caption', 'folded', 'transcript')
    check(typeof input.src === 'string' && filePattern.test(input.src), 'src 请填写文件。用命令行上传时可以写本地路径，用接口时先上传文件，再填返回的 asset 地址。')
    check(Number.isSafeInteger(input.size) && Number(input.size) >= 0, 'size 请填写文件的字节数。')
    check(input.folded === undefined || typeof input.folded === 'boolean', 'folded 请填写 true 或 false。')
    return { type, src: input.src, name: words(input.name, 'name', 200), size: Number(input.size), ...optional(input, 'caption', 300), ...input.folded === true && { folded: true },
      ...input.transcript !== undefined && { transcript: transcript(input.transcript, input.src) } }
  }
  if (type === 'stats') {
    only(input, 'type', 'id', 'title', 'items', 'source')
    const items = many(input.items, 'items', 1, 12).map((value, index): Stat => {
      const field = 'items[' + index + ']', item = fields(value, field)
      only(item, 'id', 'label', 'value', 'unit', 'change', 'good', 'note', 'trend')
      check(typeof item.value === 'number' && Number.isFinite(item.value) || typeof item.value === 'string' && item.value.length <= 30, field + '.value 请填写数字，或 30 个字以内的文字，' + shown(item.value) + '。')
      check(item.good === undefined || item.good === 'up' || item.good === 'down', field + '.good 可用 up（涨是好事）、down（跌是好事）。不写就不上颜色。')
      const trend = item.trend === undefined ? undefined : many(item.trend, field + '.trend', 2, 60)
      check(!trend || trend.every(number => typeof number === 'number' && Number.isFinite(number)), field + '.trend 请填写数字。')
      return { id: item.id === undefined ? 'n' + (index + 1) : name(item.id, field + '.id'), label: unfinished(item.label, field + '.label', 60), value: item.value as string | number,
        ...optional(item, 'unit', 20), ...optional(item, 'change', 20), ...item.good !== undefined && { good: item.good as 'up' }, ...optional(item, 'note', 60), ...trend && { trend: trend as number[] } }
    })
    distinct(items.map(item => item.id), '数字的 id')
    return { type, id: name(input.id, 'id'), ...optional(input, 'title', 120), items, ...sourceName(input) }
  }
  if (type === 'live') {
    only(input, 'type', 'id', 'connection', 'input', 'title', 'view', 'path', 'fields', 'every')
    const view = input.view ?? 'table', values = fields(input.input ?? {}, 'input')
    check(['table', 'value', 'bar', 'line', 'text'].includes(String(view)), 'view 可用 table、value、bar、line、text。')
    check(JSON.stringify(values).length <= 16_000, 'input 太长。')
    check(input.every === undefined || Number.isInteger(input.every) && Number(input.every) >= 30 && Number(input.every) <= 86_400, 'every 请填写 30 至 86400 之间的整数，单位是秒。')
    const shown = input.fields === undefined ? undefined : many(input.fields, 'fields', 1, 20).map((value, index) => {
      const field = 'fields[' + index + ']', item = fields(value, field)
      only(item, 'key', 'label')
      return { key: words(item.key, field + '.key', 200), ...optional(item, 'label', 60) }
    })
    return { type, id: name(input.id, 'id'), connection: words(input.connection, 'connection', 40), input: values, ...optional(input, 'title', 120), view: view as Live['view'],
      ...optional(input, 'path', 200), ...shown && { fields: shown }, ...input.every === undefined ? {} : { every: Number(input.every) } }
  }
  only(input, 'type', 'text')
  return { type: 'notes', text: unfinished(input.text, 'text', 20_000) }
}

/** Every picture a work refers to. Publishing opens exactly these to readers. */
export function assetsIn(blocks: unknown): Set<string> {
  const found = new Set<string>()
  JSON.stringify(blocks, (_, value) => {
    if (typeof value === 'string' && filePattern.test(value)) found.add(value.slice(6))
    return value
  })
  return found
}

/** Nested blocks count too: a callout can hold a check. */
export function reviewBlocks(blocks: unknown): ReviewBlock[] {
  if (!Array.isArray(blocks)) return []
  return blocks.flatMap((block: Fields) => isReviewType(block?.type) ? [block as unknown as ReviewBlock]
    : [...reviewBlocks(block?.blocks), ...reviewBlocks(block?.children)])
}

const reviewIds = (blocks: unknown) => reviewBlocks(blocks).flatMap(block => 'id' in block ? [block.id] : [])

/** `before` is what the document already holds. An old pair must not stop edits elsewhere, so only a new one is refused. */
export function uniqueReviewIds(blocks: unknown, before: unknown = []) {
  const count = (ids: string[]) => ids.reduce((found, id) => found.set(id, (found.get(id) ?? 0) + 1), new Map<string, number>())
  const had = count(reviewIds(before))
  const repeated = [...count(reviewIds(blocks))].find(([id, times]) => times > Math.max(1, had.get(id) ?? 0))?.[0]
  check(repeated === undefined, '内容块的 id ' + JSON.stringify(repeated) + ' 重复了。每个方案对比、验收项、表格和图表要用不同的 id。')
}

/** A verdict belongs to the evidence a person saw. New evidence makes it ask again. */
export function fingerprint(block: Check, picked?: unknown) {
  const { claim, by, design, before, after, evidence, reason } = block
  // A check without its own picture shows the picked design. Picking another one changes what the person compared.
  const compared = design && !before && typeof picked === 'string' ? [picked] : []
  let hash = 0x811c9dc5
  for (const char of JSON.stringify([claim, by, design, before, after, evidence, reason, ...compared])) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0
  return hash.toString(36)
}
