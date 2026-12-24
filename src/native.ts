import * as Y from 'yjs'
import { parseUrl } from './address.ts'
import { ContentError } from './errors.ts'
import { parseProject, validateProject, type Project } from './domain.ts'
import { voteLimits } from './votes.ts'
import { assetPattern, assetsIn, isDay, isReference, isReviewType, readReviewBlock, reviewTypes, uniqueReviewIds, type Check, type Gallery, type Notes, type Picture } from './review.ts'
import { itemFields, readCalendar, storedCalendar } from './calendar.ts'

export { isDay }

export const boardShapeTypes = ['note', 'text', 'rect', 'ellipse', 'diamond', 'triangle', 'hexagon', 'star', 'cloud',
  'frame', 'icon', 'arrow', 'line', 'pen', 'image'] as const

/** Boards store a name from this list. Icon markup never travels in a shape. */
export const boardIcons: readonly string[] = `
  check x circle-check circle-x triangle-alert info circle-question-mark star heart thumbs-up thumbs-down smile
  frown meh laugh party-popper flag bookmark tag map-pin map compass navigation globe house building-2 store
  school hospital factory tent tree-pine trees leaf flower sprout sun moon cloud cloud-rain snowflake zap flame
  droplet umbrella mountain waves car bus train-front bike plane ship truck rocket footprints user users
  user-check baby bot brain hand handshake eye ear message-circle mail phone video mic bell megaphone send link
  calendar clock alarm-clock hourglass file-text folder clipboard-check list-checks notebook-pen book-open
  newspaper image camera film music headphones palette brush pencil scissors ruler lightbulb target trophy
  medal gift cake coffee utensils pizza apple shopping-cart shopping-bag credit-card wallet banknote receipt
  percent chart-column chart-line chart-pie trending-up trending-down database server cpu monitor laptop
  smartphone printer wifi battery plug key lock lock-open shield-check bug wrench hammer settings package box
  layers puzzle code terminal git-branch workflow network search funnel download upload refresh-cw play power
  trash-2 arrow-right arrow-left arrow-up arrow-down plus minus dog cat bird fish paw-print stethoscope pill
  dumbbell gamepad-2 ticket luggage bed glasses shirt gem crown ghost anchor
`.trim().split(/\s+/)

// An omitted style keeps the look of boards saved before the style existed.
export const boardStyles = {
  fill: ['none', 'semi', 'solid'],
  stroke: ['draw', 'solid', 'dashed', 'dotted'],
  size: ['s', 'm', 'l', 'xl'],
  font: ['sans', 'hand', 'serif', 'mono'],
  align: ['left', 'center', 'right'],
  heads: ['end', 'both', 'none'],
} as const
type BoardStyle = { [Name in keyof typeof boardStyles]?: typeof boardStyles[Name][number] }

export type BoardShape = BoardStyle & {
  id: string
  type: typeof boardShapeTypes[number]
  x: number
  y: number
  w: number
  h: number
  color: string
  text?: string
  /** Offsets from the stroke's top-left corner. */
  points?: [number, number][]
  /** An arrow can follow a shape at either end. */
  from?: string
  to?: string
  /** How far a connector's middle sits from the straight line, to the left of its direction. */
  bend?: number
  /** Clockwise degrees around the centre of the shape. */
  rotation?: number
  opacity?: number
  /** Shapes that share a name are selected and moved together. */
  group?: string
  icon?: string
  /** The asset address of a picture, the same kind a document stores. */
  src?: string
  alt?: string
  order?: number
}

export const isConnector = (shape: Pick<BoardShape, 'type'>) => shape.type === 'arrow' || shape.type === 'line'

const outlined = ['rect', 'ellipse', 'diamond', 'triangle', 'hexagon', 'star', 'cloud']
/** Which optional fields a kind of shape understands. Editors and imports share this list. */
export function boardFields(type: BoardShape['type']): (keyof BoardShape)[] {
  const common: (keyof BoardShape)[] = ['opacity', 'group']
  if (type === 'pen') return [...common, 'points', 'stroke', 'size', 'rotation']
  if (type === 'arrow' || type === 'line') {
    return [...common, 'from', 'to', 'bend', 'stroke', 'size', 'font', ...(type === 'arrow' ? ['heads' as const] : [])]
  }
  if (type === 'icon') return [...common, 'icon', 'rotation', 'size']
  if (type === 'image') return [...common, 'src', 'alt', 'rotation']
  if (type === 'frame') return common
  return [...common, 'rotation', 'size', 'font', 'align', ...(outlined.includes(type) ? ['fill', 'stroke'] as const : [])]
}

type NativeData = { version: 1; epoch?: string; update: string }

export function nativeData(project: Project): NativeData {
  const data = JSON.parse(project.files[project.kind + '.json'])
  if (data?.version !== 1 || typeof data.update !== 'string' ||
      (data.epoch !== undefined && typeof data.epoch !== 'string')) throw Error('无法读取作品内容。')
  return data
}

export function openNative(project: Project) {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, Uint8Array.from(atob(nativeData(project).update), c => c.charCodeAt(0)))
  return doc
}

export function encodeNative(doc: Y.Doc, epoch?: string) {
  // A Worker has neither a browser window nor Node's Buffer. Use the shared Web APIs.
  const bytes = Y.encodeStateAsUpdate(doc)
  let raw = ''
  for (let n = 0; n < bytes.length; n += 8192) raw += String.fromCharCode(...bytes.subarray(n, n + 8192))
  return JSON.stringify({ version: 1, epoch, update: btoa(raw) })
}

export function saveNative(project: Project, doc: Y.Doc): Project {
  const file = project.kind + '.json'
  return { ...project, files: { ...project.files, [file]: encodeNative(doc, nativeData(project).epoch) } }
}

export function createBoard(shapes: BoardShape[] = [], title = '未命名白板'): Project {
  const doc = new Y.Doc()
  const items = boardItems(doc)
  doc.transact(() => shapes.forEach((shape, index) => addShape(items, { order: index, ...shape })))
  return { title, kind: 'board', files: { 'board.json': encodeNative(doc, crypto.randomUUID()) } }
}

export const boardItems = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>('shapes')

export function addShape(items: ReturnType<typeof boardItems>, shape: BoardShape) {
  const item = new Y.Map<unknown>()
  for (const [key, value] of Object.entries(shape)) {
    if (value !== undefined && key !== 'text') item.set(key, value)
  }
  item.set('text', new Y.Text(shape.text || ''))
  if (shape.order === undefined) item.set('order', items.size)
  items.set(shape.id, item)
}

type Fields = Record<string, unknown>

function check(value: unknown, message = '无法识别这部分内容，请保留原稿并用编辑器打开。'): asserts value {
  if (!value) throw new ContentError(message)
}

/** Point at the failing item with the same zero-based path the author wrote. */
function locate<T>(place: string, work: () => T): T {
  try { return work() } catch (error) {
    if (!(error instanceof ContentError)) throw error
    throw new ContentError(place + (/^(?:blocks|rows|shapes|changes)\[/.test(error.message) ? '.' : '：') + error.message)
  }
}
const shown = (value: unknown) => String(JSON.stringify(value)).slice(0, 60)
const received = (value: unknown) => value === undefined ? '现在没有填写' : '收到 ' + shown(value)

function fields(value: unknown): Fields {
  check(value && typeof value === 'object' && !Array.isArray(value), '请填写 JSON 对象，' + received(value) + '。')
  return value as Fields
}

function only(item: Fields, ...allowed: string[]) {
  const extra = Object.keys(item).find(key => !allowed.includes(key))
  check(extra === undefined, '无法识别字段 ' + extra + '。可用字段有 ' + allowed.join('、') + '。')
}

function list(value: unknown): unknown[] {
  check(Array.isArray(value), '请填写数组，' + received(value) + '。')
  return value
}

function string(value: unknown, nonempty = false): string {
  check(typeof value === 'string' && (!nonempty || value.trim()), (nonempty ? '请填写不为空的文字，' : '请填写文字，') + received(value) + '。')
  return value
}

function number(value: unknown, fallback?: number) {
  if (value === undefined && fallback !== undefined) return fallback
  check(typeof value === 'number' && Number.isFinite(value), '请填写有效数字，' + received(value) + '。')
  return value
}

function integer(value: unknown, min: number, max: number, fallback?: number) {
  const n = number(value, fallback)
  check(Number.isInteger(n) && n >= min && n <= max, '请填写 ' + min + ' 至 ' + max + ' 之间的整数。')
  return n
}

// Tiptap's collaboration extension expects consecutive styled runs in a single Y.XmlText.
type Inline = Y.XmlElement | Y.XmlText

function element(name: string, children: Inline[] = [], attrs: Record<string, string | number | boolean> = {}) {
  const node = new Y.XmlElement(name)
  // Yjs defaults its XML typings to string attributes. The editor also stores booleans and numbers.
  const keyed: Y.XmlElement<typeof attrs> = node
  for (const [key, value] of Object.entries(attrs)) keyed.setAttribute(key, value)
  if (children.length) node.insert(0, children)
  return node
}

/** The format version that first had each kind of node. Released pages are version 1 and need no entry.
 * An editor deletes a node it does not know, for everyone, so the room turns that page away instead. */
export const nodeFormats: Record<string, number> = { mention: 2, date: 2, work: 3, poll: 3, calendar: 6, calendarItem: 6, ...Object.fromEntries(reviewTypes.map(name => [name, 2])),
  ...Object.fromEntries(['compare', 'compareTitle', 'compareOption', 'compareName', 'compareBody', 'verify', 'verifyClaim', 'verifyReason', 'verifyShot', 'verifyText', 'verifyEvidence', 'speakerNotes'].map(name => [name, 4])), words: 5, stats: 7, cite: 7 }
/** The same for shapes on a board. A page from before a shape existed does not draw it, and would move and copy around it. */
export const shapeFormats: Record<string, number> = { image: 5 }
/** The newest version of either kind of work. A page says which version it knows when it connects. */
export const documentFormat = Math.max(1, ...Object.values(nodeFormats), ...Object.values(shapeFormats))

const elements = (doc: Y.Doc) => doc.getXmlFragment('default').createTreeWalker(node => node instanceof Y.XmlElement) as Iterable<Y.XmlElement>

/** Settings of a picture or a file that change one at a time are stored apart, so changing one never undoes another. */
export const blockFields: Record<string, string[]> = { image: ['alt', 'width'], file: ['name', 'folded'] }

/** What a block holds. Words that people type in it are kept as text, so two people can type at once. */
export function stored(type: string, attrs: Record<string, unknown>, words?: string): Fields {
  const data: Fields = fields(JSON.parse(String(attrs.data)))
  for (const key of blockFields[type] ?? []) if (attrs[key] !== undefined && attrs[key] !== null) data[key] = attrs[key]
  if (words !== undefined) data.caption = words
  for (const key of ['caption', 'folded']) if (data[key] === '' || data[key] === false) delete data[key]
  return data
}

/** The typed text of a block, or nothing where it was never typed here. */
function typed(node: Y.XmlElement) {
  if (!node.length) return
  return node.toArray().map(child => {
    check(child instanceof Y.XmlElement && child.nodeName === 'words')
    return child.toArray().map(text => {
      check(text instanceof Y.XmlText)
      return text.toDelta().map((part: { insert?: unknown }) => string(part.insert)).join('')
    }).join('')
  }).join('')
}
const words = (text: string) => element('words', text ? [new Y.XmlText(text)] : [])

/** The version a page needs before it may edit this document or board. */
export function formatNeeded(doc: Y.Doc) {
  // Asking for a missing part would add it to the work, so look before reading.
  // A page from before these changes shows the old value and would write it back.
  let needed = doc.share.has('fields') && fieldChanges(doc).size ? 5 : 1
  if (doc.share.has('shapes')) for (const item of boardItems(doc).values()) {
    needed = Math.max(needed, shapeFormats[String(item.get('type'))] ?? 1)
  }
  // A page that does not know a poll is anonymous would drop that as it edits, and later votes would carry names.
  for (const node of elements(doc)) needed = Math.max(needed, node.nodeName === 'file' && String(node.getAttribute('data')).includes('"transcript":') ? 7 : node.nodeName === 'poll' && node.getAttribute('anonymous') ? 4 : blockFields[node.nodeName]?.some(key => node.getAttribute(key) !== undefined) ? 5 : nodeFormats[node.nodeName] ?? 1)
  return needed
}

/** What a document offers to decide on. It reads only those parts, so one odd paragraph cannot stop every decision. */
export function decisionBlocks(project: Project): unknown[] {
  if (project.kind !== 'document') return []
  return Array.from(elements(openNative(project))).flatMap((node): unknown[] => {
    const type = node.nodeName
    if (type === 'poll' || type === 'compare' || type === 'verify') return readBlocks([node])
    if (type === 'choice') return [{ choice: { id: node.getAttribute('id'), options: String(node.getAttribute('options') ?? '').split('\n') } }]
    if (!isReviewType(type)) return []
    try { return [readReviewBlock({ type, ...JSON.parse(String(node.getAttribute('data'))) })] } catch { return [] }
  })
}

/** The draft holds words for the speaker only. Every copy a reader can reach goes through here. */
export function publicProject(project: Project): Project {
  if (project.kind !== 'document') return project
  const doc = openNative(project), fragment = doc.getXmlFragment('default')
  const notes = Array.from(elements(doc)).filter(node => node.nodeName === 'notes' || node.nodeName === 'speakerNotes')
  if (!notes.length && !fieldChanges(doc).size) return project
  for (const node of notes) remove(node)
  // These hold what cells said before they were changed.
  fieldChanges(doc).clear()
  if (!fragment.length) fragment.insert(0, [element('paragraph')])
  return saveNative(project, doc)
}

function remove(node: Y.XmlElement) {
  const parent = node.parent as Y.XmlElement
  parent.delete(parent.toArray().indexOf(node))
  if (parent.length || !(parent instanceof Y.XmlElement)) return
  // A container needs something inside. A cell keeps its place in the grid, anything else goes too.
  if (parent.nodeName === 'tableCell' || parent.nodeName === 'tableHeader') parent.insert(0, [element('paragraph')])
  else remove(parent)
}

const works = ['document', 'board', 'html', 'react', 'markdown', 'bundle']
const marks = ['bold', 'italic', 'underline', 'strike', 'code', 'highlight']
export const documentThemes = ['ink', 'paper', 'pine', 'night'] as const
export type DocumentTheme = typeof documentThemes[number]
const tones = ['note', 'tip', 'warning']
const alignments = ['center', 'right', 'justify']
const tableLimit = { rows: 200, columns: 30 }

/** The latest change to each place in a data block, so changes made at once are all kept. See web/native/doc/data. */
export const fieldChanges = (doc: Y.Doc) => doc.getMap<unknown>('fields')

/** Reading preferences live beside the body, so they sync and restore with it. */
export const documentSettings = (doc: Y.Doc) => doc.getMap<unknown>('settings')

export function documentTheme(doc: Y.Doc): DocumentTheme {
  const theme = documentSettings(doc).get('theme')
  return documentThemes.find(name => name === theme) ?? 'ink'
}
const linkDefaults = { target: '_blank', rel: 'noopener noreferrer nofollow', class: null, title: null }

function href(value: unknown) {
  const address = string(value, true)
  const url = parseUrl(address)
  check(url && ['http:', 'https:', 'mailto:'].includes(url.protocol), 'href 请使用完整的 https 或 mailto 地址，' + received(address) + '。')
  return address
}

function inline(input: unknown): Inline[] {
  if (typeof input === 'string') return input ? [new Y.XmlText(input)] : []
  const nodes: Inline[] = []
  let runs: Fields[] = []
  function flush() {
    if (!runs.length) return
    const text = new Y.XmlText()
    text.applyDelta(runs, { sanitize: false })
    nodes.push(text)
    runs = []
  }
  for (const value of list(input)) {
    const run = fields(value)
    if (run.break === true) {
      only(run, 'break')
      flush()
      nodes.push(element('hardBreak'))
      continue
    }
    if (run.choice !== undefined) {
      only(run, 'choice')
      flush()
      nodes.push(choice(run.choice))
      continue
    }
    if (run.mention !== undefined) {
      only(run, 'mention')
      const person = fields(run.mention)
      only(person, 'name', 'id')
      const name = string(person.name, true).trim()
      check(name.length <= 60 && !/[\r\n]/.test(name), 'mention.name 最多 60 个字。')
      flush()
      nodes.push(element('mention', [], { name, ...person.id === undefined ? {} : { id: string(person.id, true).slice(0, 64) } }))
      continue
    }
    if (run.work !== undefined) {
      only(run, 'work')
      const work = fields(run.work)
      only(work, 'id', 'title', 'kind')
      const title = string(work.title, true).trim()
      check(typeof work.id === 'string' && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(work.id), 'work.id 请填作品编号，' + received(work.id) + '。')
      check(title.length <= 120 && !/[\r\n]/.test(title), 'work.title 最多 120 个字。')
      check(work.kind === undefined || works.includes(string(work.kind)), 'work.kind 可用 ' + works.join('、') + '。')
      flush()
      nodes.push(element('work', [], { id: work.id, title, ...work.kind !== undefined && { kind: string(work.kind) } }))
      continue
    }
    if (run.date !== undefined) {
      only(run, 'date')
      check(isDay(run.date), 'date 请写成 2026-01-31，' + received(run.date) + '。')
      flush()
      nodes.push(element('date', [], { value: run.date }))
      continue
    }
    if (run.cite !== undefined) {
      only(run, 'cite')
      const source = fields(run.cite)
      only(source, 'title', 'href', 'quote')
      const title = string(source.title, true).trim()
      check(title.length <= 120 && !/[\r\n]/.test(title), 'cite.title 最多 120 个字。')
      check(source.quote === undefined || string(source.quote).length <= 1000, 'cite.quote 最多 1000 个字。')
      const address = source.href === undefined ? undefined : href(source.href)
      check(!address?.startsWith('mailto:'), 'cite.href 请填写网页地址。')
      flush()
      nodes.push(element('cite', [], { title, ...address !== undefined && { href: address }, ...source.quote !== undefined && { quote: string(source.quote) } }))
      continue
    }
    only(run, 'text', 'marks', 'href')
    const attributes: Fields = {}
    if (run.href !== undefined) attributes.link = { href: href(run.href), ...linkDefaults }
    for (const mark of run.marks === undefined ? [] : list(run.marks)) {
      check(typeof mark === 'string' && marks.includes(mark) && !(mark in attributes), '文字样式可用 ' + marks.join('、') + '，每种写一次。' + received(mark) + '。')
      attributes[mark] = {}
    }
    check(!attributes.code || Object.keys(attributes).length === 1, '行内代码不能搭配其他样式。')
    const insert = string(run.text)
    check(insert.length || !Object.keys(attributes).length, '有样式的文字不能为空。')
    if (insert) runs.push({ insert, attributes })
  }
  flush()
  return nodes
}

// The editor keeps options as one string. Two peers never see a half-replaced list.
function choice(input: unknown) {
  const item = fields(input)
  only(item, 'id', 'options', 'recommend', 'answer')
  const options = list(item.options).map(value => {
    const option = string(value, true).trim()
    check(option.length <= 80 && !/[\r\n]/.test(option), '每个选项最多 80 个字，不能换行。')
    return option
  })
  check(options.length >= 2 && options.length <= 12 && new Set(options).size === options.length, '请提供 2 至 12 个不同的选项。')
  const attrs: Record<string, string> = { id: item.id === undefined ? crypto.randomUUID() : string(item.id, true), options: options.join('\n') }
  if (item.recommend !== undefined) {
    check(options.includes(string(item.recommend)), '推荐项需要出现在选项中。')
    attrs.recommend = string(item.recommend)
  }
  // A reader may write an answer that the author did not list.
  if (item.answer !== undefined) attrs.answer = string(item.answer, true)
  return element('choice', [], attrs)
}

/** The answer each inline choice holds in the text. */
export function writtenAnswers(project: Project) {
  const found = new Map<string, string | null>()
  if (project.kind !== 'document') return found
  const choices = openNative(project).getXmlFragment('default').createTreeWalker(node => node instanceof Y.XmlElement && node.nodeName === 'choice')
  for (const node of choices as Iterable<Y.XmlElement>) found.set(String(node.getAttribute('id')), node.getAttribute('answer') ?? null)
  return found
}

function alignment(block: Fields): Record<string, string> {
  if (block.align === undefined) return {}
  check(alignments.includes(string(block.align)), '对齐方式可用 center、right 或 justify。')
  return { textAlign: string(block.align) }
}

function tableCell(input: unknown, header: boolean, depth: number) {
  const cell = input && typeof input === 'object' && !Array.isArray(input) ? fields(input) : { text: input }
  only(cell, 'text', 'blocks', 'header', 'colspan', 'rowspan', 'widths')
  check(cell.text === undefined || cell.blocks === undefined, '单元格请选用 text 或 blocks。')
  check(cell.header === undefined || typeof cell.header === 'boolean', '请用 true 或 false 标记表头。')
  const colspan = integer(cell.colspan, 1, tableLimit.columns, 1)
  const rowspan = integer(cell.rowspan, 1, tableLimit.rows, 1)
  const content = cell.blocks === undefined ? [element('paragraph', inline(cell.text ?? ''))] : writeBlocks(cell.blocks, depth + 1)
  check(content.length, '请填写单元格内容。')
  const node = element(cell.header ?? header ? 'tableHeader' : 'tableCell', content, { colspan, rowspan })
  if (cell.widths !== undefined) {
    const widths = list(cell.widths).map(value => integer(value, 0, 4000))
    check(widths.length === colspan, '列宽数量要与合并的列数相同。')
    const sized: Y.XmlElement<{ colwidth: number[] }> = node as never
    sized.setAttribute('colwidth', widths)
  }
  return { node, colspan, rowspan }
}

function table(block: Fields, depth: number) {
  only(block, 'type', 'header', 'rows')
  check(block.header === undefined || typeof block.header === 'boolean', '请用 true 或 false 标记表头。')
  const rows = list(block.rows)
  check(rows.length > 0 && rows.length <= tableLimit.rows, '表格需要 1 至 200 行。')
  // Merged cells reserve places in later rows. Every row must fill the same grid.
  const reserved: number[] = rows.map(() => 0)
  let width: number | undefined
  const nodes = rows.map((row, index) => {
    const cells = locate('rows[' + index + ']', () => list(row).map(cell => tableCell(cell, index === 0 && (block.header ?? true) === true, depth)))
    for (const cell of cells) {
      check(index + cell.rowspan <= rows.length, '合并的行超出了表格。')
      for (let below = 0; below < cell.rowspan; below++) reserved[index + below] += cell.colspan
    }
    width ??= reserved[index]
    check(cells.length && reserved[index] === width && width <= tableLimit.columns, '每行的列数要相同，最多 30 列。')
    return element('tableRow', cells.map(cell => cell.node))
  })
  return element('table', nodes)
}

const listNames = { task: 'taskList', number: 'orderedList', bullet: 'bulletList' } as const
type ListKind = keyof typeof listNames

function listItem(block: Fields, type: ListKind, depth: number) {
  only(block, 'type', 'text', 'children', ...(type === 'number' ? ['start'] : type === 'task' ? ['checked'] : []))
  const children = [element('paragraph', inline(block.text))]
  if (block.children !== undefined) children.push(...writeBlocks(block.children, depth + 1))
  if (type !== 'task') return element('listItem', children)
  check(block.checked === undefined || typeof block.checked === 'boolean', '请用 true 或 false 表示任务完成情况。')
  return element('taskItem', children, { checked: block.checked ?? false })
}

/** A question with options under it. Each option is ordinary text that people write together, with pictures if they help. */
function poll(block: Fields, depth: number) {
  only(block, 'type', 'id', 'question', 'options', 'multiple', 'closed', 'anonymous')
  for (const name of ['multiple', 'closed', 'anonymous']) check(block[name] === undefined || typeof block[name] === 'boolean', name + ' 请填写 true 或 false。')
  const options = list(block.options)
  check(options.length > 0 && options.length <= voteLimits.options, '投票需要 1 至 ' + voteLimits.options + ' 个选项。')
  const id = (value: unknown, field: string) => {
    if (value === undefined) return crypto.randomUUID().slice(0, 8)
    check(isReference(value), field + ' 用 1 至 40 个字母、数字、横线或下划线。')
    return value as string
  }
  const seen = new Set<string>()
  const nodes = options.map((value, index) => locate('options[' + index + ']', () => {
    const option = fields(typeof value === 'string' ? { text: value } : value)
    only(option, 'id', 'text', 'blocks')
    const key = id(option.id, 'id')
    check(!seen.has(key), '选项的 id 不能重复。')
    seen.add(key)
    const more = option.blocks === undefined ? [] : writeBlocks(option.blocks, depth + 1)
    check(more.every(node => node.nodeName === 'paragraph' || node.nodeName === 'image'), '选项里只能放 paragraph 和 image。')
    return element('pollOption', [element('paragraph', inline(option.text ?? '')), ...more], { id: key })
  }))
  return element('poll', [element('pollTitle', inline(block.question ?? '')), ...nodes], { id: id(block.id, 'id'), multiple: block.multiple === true, closed: block.closed === true,
    anonymous: block.anonymous === true })
}

/* A comparison, a check and speaker notes are written on the page, each field its own text, so that
 * two people in different fields, or even in the same one, keep both sets of words. Outside the
 * document they read as the gallery, check and notes blocks. */

const plainText = (name: string, value = '') => element(name, value ? [new Y.XmlText(value)] : [])
const pictureNode = (src: string, alt?: string) => element('image', [], { data: JSON.stringify({ src, alt: alt || '图片' }) })

function compare(data: Gallery) {
  return element('compare', [plainText('compareTitle', data.question), ...data.options.map(option => element('compareOption', [
    plainText('compareName', option.label), ...option.image ? [pictureNode(option.image, option.label)] : [],
    // Beside a picture or a page the words are its note. Without one they are the option itself.
    plainText('compareBody', [option.text, option.note].filter(Boolean).join('\n')),
  ], { id: option.id, ...option.html !== undefined && { html: option.html }, ...data.recommend === option.id && { recommend: true } }))],
  { id: data.id, ...data.height !== undefined && { height: data.height } })
}

function verify(data: Check) {
  const shot = (side: 'before' | 'after', picture?: Picture) => picture ? [element('verifyShot',
    [...picture.image ? [pictureNode(picture.image, picture.label)] : [], ...picture.text !== undefined ? [plainText('verifyText', picture.text)] : []],
    { side, ...picture.label !== undefined && { label: picture.label }, ...picture.html !== undefined && { html: picture.html } })] : []
  return element('verify', [plainText('verifyClaim', data.claim), ...data.reason !== undefined ? [plainText('verifyReason', data.reason)] : [],
    ...shot('before', data.before), ...shot('after', data.after), ...data.evidence !== undefined ? [plainText('verifyEvidence', data.evidence)] : []],
  { id: data.id, by: data.by, ...data.design !== undefined && { design: data.design }, ...data.height !== undefined && { height: data.height } })
}

const childElements = (node: Y.XmlElement, name?: string) => node.toArray().filter((child): child is Y.XmlElement => child instanceof Y.XmlElement && (!name || child.nodeName === name))
const wordsIn = (node: Y.XmlElement): string => node.toArray().map(child => child instanceof Y.XmlText
  ? child.toDelta().map((part: Fields) => String(part.insert)).join('') : child instanceof Y.XmlElement && child.nodeName === 'hardBreak' ? '\n' : '').join('')
/** Concurrent edits can leave two parts of one kind. Their words are all kept. */
const partText = (node: Y.XmlElement, name: string) => childElements(node, name).map(wordsIn).join('\n')
function imageIn(node: Y.XmlElement): string | undefined {
  const [image] = childElements(node, 'image')
  try { return image && String(JSON.parse(String(image.getAttribute('data'))).src) } catch { return }
}
const attribute = (node: Y.XmlElement, name: string) => (node.getAttributes() as Fields)[name] ?? undefined

function readCompare(node: Y.XmlElement): Gallery {
  const options = childElements(node, 'compareOption')
  const recommended = options.find(option => attribute(option, 'recommend'))
  const height = attribute(node, 'height')
  return { type: 'gallery', id: String(attribute(node, 'id') ?? ''), question: partText(node, 'compareTitle'), options: options.map(option => {
    const image = imageIn(option), html = attribute(option, 'html'), body = partText(option, 'compareBody')
    return { id: String(attribute(option, 'id') ?? ''),
      ...image !== undefined ? { image } : html !== undefined ? { html: String(html) } : { text: body },
      label: partText(option, 'compareName'), ...(image !== undefined || html !== undefined) && body && { note: body } }
  }), ...recommended && { recommend: String(attribute(recommended, 'id')) }, ...height !== undefined && { height: Number(height) } }
}

function readVerify(node: Y.XmlElement): Check {
  const by = (['agent', 'gap'] as const).find(name => name === attribute(node, 'by')) ?? 'person'
  const picture = (side: string): Picture | undefined => {
    const shot = childElements(node, 'verifyShot').find(item => attribute(item, 'side') === side)
    if (!shot) return
    const image = imageIn(shot), html = attribute(shot, 'html'), text = partText(shot, 'verifyText'), label = attribute(shot, 'label')
    if (image === undefined && html === undefined && !text) return
    // Words written beside a picture or a page are kept with it.
    return { ...label !== undefined && { label: String(label) }, ...text && { text }, ...image !== undefined ? { image } : html !== undefined && { html: String(html) } }
  }
  const before = picture('before'), after = picture('after'), design = attribute(node, 'design'), height = attribute(node, 'height')
  const evidence = partText(node, 'verifyEvidence'), reason = partText(node, 'verifyReason')
  return { type: 'check', id: String(attribute(node, 'id') ?? ''), claim: partText(node, 'verifyClaim'), by,
    ...design !== undefined && { design: String(design) }, ...before && design === undefined && { before }, ...after && { after },
    // An empty part is not there, except where the kind of check calls for it.
    ...(evidence || by === 'agent' && !after) && { evidence }, ...(reason || by === 'gap') && { reason }, ...height !== undefined && { height: Number(height) } }
}

export function writeBlocks(input: unknown, depth = 0): Y.XmlElement[] {
  check(depth < 32, '请减少列表或引用的嵌套层数。')
  const blocks: Y.XmlElement[] = []
  let current: { type: ListKind; items: Y.XmlElement[]; start: number } | undefined
  function flush() {
    if (!current) return
    const { type, items, start } = current
    blocks.push(element(listNames[type], items, type === 'number' ? { start } : {}))
    current = undefined
  }
  const write = (value: unknown) => {
    const block = fields(value)
    const type = block.type
    if (type === 'bullet' || type === 'number' || type === 'task') {
      if (type !== current?.type || block.start !== undefined) {
        flush()
        current = { type, items: [], start: integer(block.start, 1, Number.MAX_SAFE_INTEGER, 1) }
      }
      current.items.push(listItem(block, type, depth))
      return
    }
    flush()
    if (type === 'paragraph' || type === 'heading') {
      only(block, 'type', 'text', 'align', ...(type === 'heading' ? ['level'] : []))
      blocks.push(element(type, inline(block.text), {
        ...alignment(block), ...(type === 'heading' ? { level: integer(block.level, 1, 6, 1) } : {}),
      }))
    } else if (type === 'table') {
      blocks.push(table(block, depth))
    } else if (type === 'callout') {
      only(block, 'type', 'tone', 'blocks')
      const tone = block.tone === undefined ? 'note' : string(block.tone)
      check(tones.includes(tone), 'tone 可用 note、tip 或 warning，' + received(tone) + '。')
      const content = writeBlocks(block.blocks, depth + 1)
      check(content.length, '请填写提示内容。')
      blocks.push(element('callout', content, { tone }))
    } else if (type === 'poll') {
      blocks.push(poll(block, depth))
    } else if (type === 'calendar') {
      const { id, span, from, items } = readCalendar(block)
      // A person is kept as one value, so two reassignments at once cannot mix a name with another number.
      blocks.push(element('calendar', items.map(item => element('calendarItem', [], item as unknown as Record<string, string>)), { id, span, from }))
    } else if (type === 'embed') {
      only(block, 'type', 'html', 'height')
      // Empty is a block someone has just put in and not filled yet.
      blocks.push(element('embed', [words(string(block.html))], { html: '', height: integer(block.height, 80, 1600, 220) }))
    } else if (type === 'quote') {
      only(block, 'type', 'blocks')
      const quote = writeBlocks(block.blocks, depth + 1)
      check(quote.length, '请填写引用内容。')
      blocks.push(element('blockquote', quote))
    } else if (type === 'code') {
      only(block, 'type', 'text', 'language')
      const attrs: Record<string, string> = block.language === undefined ? {} : { language: string(block.language) }
      blocks.push(element('codeBlock', inline(string(block.text)), attrs))
    } else if (type === 'gallery') {
      blocks.push(compare(readReviewBlock(block) as Gallery))
    } else if (type === 'check') {
      blocks.push(verify(readReviewBlock(block) as Check))
    } else if (type === 'notes') {
      blocks.push(plainText('speakerNotes', (readReviewBlock(block) as Notes).text))
    } else if (isReviewType(type)) {
      const { type: _, ...data } = readReviewBlock(block) as unknown as Fields
      const { caption = '', ...rest } = data
      blocks.push(blockFields[type] ? element(type, [words(string(caption))], { data: JSON.stringify(rest) }) : element(type, [], { data: JSON.stringify(data) }))
    } else {
      check(type === 'divider', 'type 可用 heading、paragraph、bullet、number、task、quote、code、table、callout、poll、calendar、embed、divider、' + reviewTypes.join('、') + '，' + received(type) + '。')
      only(block, 'type')
      blocks.push(element('horizontalRule'))
    }
  }
  list(input).forEach((value, index) => locate('blocks[' + index + ']', () => write(value)))
  flush()
  return blocks
}
function readInline(parent: Y.XmlElement): string | Fields[] {
  const runs: Fields[] = []
  for (const node of parent.toArray()) {
    if (node instanceof Y.XmlElement) {
      if (node.nodeName === 'choice') {
        const { options, ...attrs }: Fields = node.getAttributes()
        only(attrs, 'id', 'recommend', 'answer')
        runs.push({ choice: { ...attrs, options: string(options).split('\n') } })
        continue
      }
      if (node.nodeName === 'mention') {
        const { name, id, ...rest }: Fields = node.getAttributes()
        only(rest)
        runs.push({ mention: { name: string(name), ...id !== undefined && id !== null && { id } } })
        continue
      }
      if (node.nodeName === 'work') {
        const { id, title, kind, ...rest }: Fields = node.getAttributes()
        only(rest)
        runs.push({ work: { id: string(id), title: string(title), ...kind !== undefined && kind !== null && { kind } } })
        continue
      }
      if (node.nodeName === 'cite') {
        const { title, href: address, quote, ...rest }: Fields = node.getAttributes()
        only(rest)
        runs.push({ cite: { title: string(title), ...address ? { href: string(address) } : {}, ...quote ? { quote: string(quote) } : {} } })
        continue
      }
      if (node.nodeName === 'date') {
        runs.push({ date: string(node.getAttribute('value')) })
        continue
      }
      check(node.nodeName === 'hardBreak' && !node.length)
      only(node.getAttributes())
      runs.push({ break: true })
      continue
    }
    check(node instanceof Y.XmlText)
    only(node.getAttributes())
    for (const { insert, attributes = {} } of node.toDelta()) {
      const run: Fields = { text: string(insert) }
      const styles: string[] = []
      for (const [key, value] of Object.entries(attributes)) {
        const attrs = fields(value)
        if (key === 'link') {
          only(attrs, 'href', ...Object.keys(linkDefaults))
          for (const [name, expected] of Object.entries(linkDefaults)) {
            check(attrs[name] === undefined || attrs[name] === expected)
          }
          run.href = href(attrs.href)
        } else {
          check(marks.includes(key))
          only(attrs)
          styles.push(key)
        }
      }
      if (styles.length) run.marks = styles
      runs.push(run)
    }
  }
  if (runs.every(r => Object.keys(r).length === 1 && 'text' in r)) return runs.map(r => r.text).join('')
  return runs
}

function readCell(cell: unknown, header: boolean, depth: number): unknown {
  check(cell instanceof Y.XmlElement && (cell.nodeName === 'tableCell' || cell.nodeName === 'tableHeader'))
  const attrs: Fields = cell.getAttributes()
  only(attrs, 'colspan', 'rowspan', 'colwidth')
  const item: Fields = {}
  if ((cell.nodeName === 'tableHeader') !== header) item.header = !header
  if ((attrs.colspan ?? 1) !== 1) item.colspan = attrs.colspan
  if ((attrs.rowspan ?? 1) !== 1) item.rowspan = attrs.rowspan
  if (attrs.colwidth) item.widths = attrs.colwidth
  const blocks = readBlocks(cell.toArray(), depth + 1)
  const [first] = blocks
  const plain = blocks.length === 1 && first.type === 'paragraph' && first.align === undefined
  if (plain && !Object.keys(item).length) return first.text
  return { ...item, ...(plain ? { text: first.text } : { blocks }) }
}

function readTable(node: Y.XmlElement, depth: number): Fields {
  only(node.getAttributes())
  const rows = node.toArray().map(row => {
    check(row instanceof Y.XmlElement && row.nodeName === 'tableRow' && row.length)
    only(row.getAttributes())
    return row.toArray()
  })
  check(rows.length)
  const header = rows[0].every(cell => cell instanceof Y.XmlElement && cell.nodeName === 'tableHeader')
  return { type: 'table', header, rows: rows.map((row, index) => row.map(cell => readCell(cell, header && index === 0, depth))) }
}

export function readBlocks(nodes: ReturnType<Y.XmlFragment['toArray']>, depth = 0): Fields[] {
  check(depth < 32)
  const blocks: Fields[] = []
  for (const node of nodes) {
    check(node instanceof Y.XmlElement)
    const type = node.nodeName, attrs: Fields = node.getAttributes()
    if (type === 'paragraph' || type === 'heading') {
      const { textAlign, ...rest } = attrs
      only(rest, ...(type === 'heading' ? ['level'] : []))
      const align = textAlign && textAlign !== 'left' ? { align: textAlign } : {}
      blocks.push({ type, ...rest, ...align, text: readInline(node) })
    } else if (type === 'table') {
      blocks.push(readTable(node, depth))
    } else if (type === 'callout') {
      only(attrs, 'tone')
      blocks.push({ type, tone: attrs.tone ?? 'note', blocks: readBlocks(node.toArray(), depth + 1) })
    } else if (type === 'poll') {
      only(attrs, 'id', 'multiple', 'closed', 'anonymous')
      const [title, ...options] = node.toArray()
      check(title instanceof Y.XmlElement && title.nodeName === 'pollTitle')
      blocks.push({ type, id: string(attrs.id ?? ''), question: readInline(title), ...(attrs.multiple ? { multiple: true } : {}), ...(attrs.closed ? { closed: true } : {}), ...(attrs.anonymous ? { anonymous: true } : {}),
        options: options.map(option => {
          check(option instanceof Y.XmlElement && option.nodeName === 'pollOption')
          const [first, ...more] = option.toArray()
          check(first instanceof Y.XmlElement && first.nodeName === 'paragraph')
          return { id: string(option.getAttribute('id') ?? ''), text: readInline(first), ...more.length && { blocks: readBlocks(more, depth + 1) } }
        }) })
    } else if (type === 'calendar') {
      only(attrs, 'id', 'span', 'from')
      blocks.push(storedCalendar(attrs, node.toArray().map(item => {
        check(item instanceof Y.XmlElement && item.nodeName === 'calendarItem' && !item.length)
        const values: Fields = item.getAttributes()
        only(values, ...itemFields, 'since')
        return values
      })))
    } else if (type === 'embed') {
      only(attrs, 'html', 'height')
      const html = typed(node)
      blocks.push({ type, ...attrs, ...html !== undefined && { html } })
    } else if (type === 'horizontalRule') {
      check(!node.length)
      only(attrs)
      blocks.push({ type: 'divider' })
    } else if (type === 'compare') {
      blocks.push(readCompare(node) as unknown as Fields)
    } else if (type === 'verify') {
      blocks.push(readVerify(node) as unknown as Fields)
    } else if (type === 'speakerNotes') {
      blocks.push({ type: 'notes', text: wordsIn(node) })
    } else if (isReviewType(type)) {
      check(blockFields[type] || !node.length)
      only(attrs, 'data', ...blockFields[type] ?? [])
      blocks.push(readReviewBlock({ type, ...stored(type, attrs, typed(node)) }) as unknown as Fields)
    } else if (type === 'blockquote') {
      only(attrs)
      blocks.push({ type: 'quote', blocks: readBlocks(node.toArray(), depth + 1) })
    } else if (type === 'codeBlock') {
      only(attrs, 'language')
      blocks.push({ type: 'code', ...attrs, text: string(readInline(node)) })
    } else {
      const kind = (Object.keys(listNames) as ListKind[]).find(key => listNames[key] === type)
      check(kind && node.length)
      only(attrs, ...(kind === 'number' ? ['start'] : []))
      node.toArray().forEach((item, index) => {
        check(item instanceof Y.XmlElement && item.nodeName === (kind === 'task' ? 'taskItem' : 'listItem'))
        const itemAttrs = item.getAttributes()
        only(itemAttrs, ...(kind === 'task' ? ['checked'] : []))
        const [first, ...rest] = item.toArray()
        check(first instanceof Y.XmlElement && first.nodeName === 'paragraph')
        // A list item has no alignment of its own in the exchange format.
        only(first.getAttributes(), 'textAlign')
        const block: Fields = { type: kind, text: readInline(first), ...itemAttrs }
        if (kind === 'number' && !index) block.start = attrs.start ?? 1
        if (rest.length) block.children = readBlocks(rest, depth + 1)
        blocks.push(block)
      })
    }
  }
  return blocks
}

export function boardSize(type: BoardShape['type']): [number, number] {
  if (type === 'note') return [192, 162]
  if (type === 'text') return [220, 48]
  if (type === 'icon') return [72, 72]
  if (type === 'frame') return [480, 320]
  if (type === 'image') return [320, 240]
  if (type === 'star' || type === 'hexagon' || type === 'cloud') return [176, 144]
  return [176, 110]
}

function shapeStyle(raw: Fields) {
  const style: Fields = {}
  for (const [name, values] of Object.entries(boardStyles)) {
    if (raw[name] === undefined) continue
    check(values.some(value => value === raw[name]), name + ' 可用 ' + values.join('、') + '。')
    style[name] = raw[name]
  }
  if (raw.rotation !== undefined) style.rotation = number(raw.rotation)
  if (raw.opacity !== undefined) {
    style.opacity = number(raw.opacity)
    check(number(raw.opacity) >= 0.1 && number(raw.opacity) <= 1, '不透明度需在 0.1 到 1 之间。')
  }
  if (raw.group !== undefined) {
    style.group = string(raw.group, true)
    check(string(raw.group).length <= 64, '分组名称最多 64 个字符。')
  }
  return style as Partial<BoardShape>
}

function normalizedShapes(input: unknown, deferLinks = false): BoardShape[] {
  const ids = new Map<string, BoardShape>()
  const values = list(input)
  const shapes = values.map((value, index) => locate(values.length > 1 ? 'shapes[' + index + ']' : 'shape', () => {
    const raw = fields(value)
    const { type } = raw
    const known = boardShapeTypes.find(name => name === type)
    check(known, 'type 可用 ' + boardShapeTypes.join('、') + '，' + received(type) + '。')
    only(raw, 'type', 'id', 'x', 'y', 'w', 'h', 'order', 'color', 'text', ...boardFields(known))
    const id = raw.id === undefined ? crypto.randomUUID() : string(raw.id, true)
    check(!ids.has(id), '白板图形编号重复。')
    const color = raw.color === undefined ? (known === 'note' ? '#ca871c' : '#1d1c1a') : string(raw.color)
    check(/^#[a-f0-9]{6}$/i.test(color), 'color 请写成 #2f6db3 这样的六位颜色值，' + received(color) + '。')
    const text = raw.text === undefined ? '' : string(raw.text)
    check(!text || (known !== 'pen' && known !== 'icon' && known !== 'image'), '请用文字图形标注画笔、图标或图片。')
    const shape: BoardShape = { type: known, id, text, color, order: number(raw.order, index), x: 0, y: 0, w: 0, h: 0 }
    Object.assign(shape, shapeStyle(raw))
    ids.set(id, shape)
    if (known === 'icon') {
      const wanted = string(raw.icon)
      const close = boardIcons.filter(name => name.split('-').some(part => wanted.includes(part))).slice(0, 6)
      check(boardIcons.includes(wanted), '没有图标 ' + shown(wanted) + '。' + (close.length ? '相近的有 ' + close.join('、') + '。' : '完整名单见 /guide/board.md。'))
      shape.icon = string(raw.icon)
    }
    if (known === 'image') {
      shape.src = string(raw.src, true)
      check(assetPattern.test(shape.src), 'src 请填上传图片后得到的 asset: 地址，' + received(raw.src) + '。')
      if (raw.alt !== undefined) shape.alt = string(raw.alt).slice(0, 300)
    }
    if (isConnector(shape)) {
      if (raw.from !== undefined) shape.from = string(raw.from, true)
      if (raw.to !== undefined) shape.to = string(raw.to, true)
      if (deferLinks) for (const field of ['x', 'y', 'w', 'h']) if (raw[field] !== undefined) number(raw[field])
      check(!shape.from || shape.from !== shape.to, '箭头需要两个不同的端点。')
      if (raw.bend !== undefined) shape.bend = number(raw.bend)
      return shape
    }
    shape.x = locate('x', () => number(raw.x))
    shape.y = locate('y', () => number(raw.y))
    if (known === 'pen') {
      let right = 0, bottom = 0
      shape.points = list(raw.points).map(value => {
        const point = list(value)
        check(point.length === 2, '画笔的每个点需要两个坐标。')
        const x = number(point[0]), y = number(point[1])
        check(x >= 0 && y >= 0, '画笔坐标从笔迹左上角起算。')
        right = Math.max(right, x)
        bottom = Math.max(bottom, y)
        return [x, y]
      })
      check(shape.points.length, '请提供画笔路径。')
      shape.w = number(raw.w, right)
      shape.h = number(raw.h, bottom)
      check(shape.w >= 0 && shape.h >= 0, '笔迹宽高不能为负数。')
      return shape
    }
    const [w, h] = boardSize(known)
    shape.w = number(raw.w, w)
    shape.h = number(raw.h, h)
    check(shape.w > 0 && shape.h > 0, '图形宽高必须大于零。')
    return shape
  }))
  if (deferLinks) return shapes
  // Resolve after indexing every item. An arrow can precede either endpoint in drawing order.
  function endpoint(id?: string) {
    if (!id) return
    const target = ids.get(id)
    check(target && !isConnector(target) && target.type !== 'pen', '箭头端点 ' + shown(id) + (target ? ' 是线条，请指向便签、文字或图形。' : ' 不存在，请填写图形的 id。'))
    return { x: target.x + target.w / 2, y: target.y + target.h / 2 }
  }
  shapes.forEach((shape, i) => {
    if (!isConnector(shape)) return
    locate('shapes[' + i + ']', () => {
      const raw = fields(values[i])
      const from = endpoint(shape.from), to = endpoint(shape.to)
      check(from || raw.x !== undefined && raw.y !== undefined, '箭头请填写 from，或填写起点 x 和 y。')
      check(to || raw.w !== undefined && raw.h !== undefined, '箭头请填写 to，或填写宽高 w 和 h。')
      shape.x = number(raw.x, from?.x)
      shape.y = number(raw.y, from?.y)
      shape.w = number(raw.w, to && to.x - shape.x)
      shape.h = number(raw.h, to && to.y - shape.y)
    })
  })
  return shapes
}
function validateNative(project: Project): asserts project is Project & {kind: 'board' | 'document'} {
  check(project.kind === 'board' || project.kind === 'document', '请选择文档或白板。')
  check(parseProject(project), '请检查标题和文件。文档或白板最多 32 个文件，合计 768 KiB。')
  const [problem] = validateProject(project)
  check(!problem, problem)
}

/** Build an editable draft from JSON. The result has a new collaboration history.
 * `replaced` holds the blocks this draft takes the place of. */
export function composeNative(input: unknown, replaced?: unknown): Project {
  const data = fields(input)
  const { kind } = data
  check(kind === 'board' || kind === 'document', 'kind 可用 document 或 board，' + received(kind) + '。')
  only(data, 'title', 'kind', 'manifest', 'files', ...(kind === 'document' ? ['blocks', 'theme'] : ['shapes']))
  const title = string(data.title, true)
  const entry = kind + '.json'
  let draft: Project
  locate(kind === 'board' ? 'shapes' : 'blocks', () => list(kind === 'board' ? data.shapes : data.blocks))
  if (kind === 'board') {
    draft = createBoard(normalizedShapes(data.shapes), title)
  } else {
    const doc = new Y.Doc()
    uniqueReviewIds(data.blocks, replaced)
    const blocks = writeBlocks(data.blocks)
    doc.getXmlFragment('default').insert(0, blocks.length ? blocks : [element('paragraph')])
    if (data.theme !== undefined) {
      check(documentThemes.some(name => name === data.theme), '文档主题可用 ink、paper、pine 或 night。')
      documentSettings(doc).set('theme', data.theme)
    }
    draft = { title, kind, files: { [entry]: encodeNative(doc, crypto.randomUUID()) } }
  }
  if (data.files !== undefined) {
    const files = fields(data.files)
    check(!Object.hasOwn(files, entry) && !Object.hasOwn(files, 'inkflow.json'), '附件不能覆盖入口或权限声明。')
    draft.files = { ...draft.files, ...Object.fromEntries(Object.entries(files).map(([key, value]) => [key, string(value)])) }
  }
  if (data.manifest !== undefined) draft.files['inkflow.json'] = JSON.stringify(fields(data.manifest))
  validateNative(draft)
  return draft
}

/** Read the current content, including attached files. Reject unknown structures to avoid lossy updates. */
export function describeNative(project: Project) {
  validateNative(project)
  const { kind, title } = project
  const { [kind + '.json']: entry, 'inkflow.json': manifest, ...files } = project.files
  const data = fields(JSON.parse(entry))
  only(data, 'version', 'epoch', 'update')
  const common = {
    title,
    ...(manifest === undefined ? {} : { manifest: fields(JSON.parse(manifest)) }),
    ...(Object.keys(files).length ? { files } : {}),
  }
  const doc = openNative(project)
  const root = kind === 'document' ? 'default' : 'shapes'
  check([...doc.share.keys()].every(k => k === root || (kind === 'document' && (k === 'settings' || k === 'fields'))))
  if (kind === 'document') {
    const blocks = readBlocks(doc.getXmlFragment(root).toArray())
    const settings: Fields = documentSettings(doc).toJSON()
    only(settings, 'theme')
    return { ...common, kind, ...(settings.theme === undefined ? {} : { theme: documentTheme(doc) }), blocks }
  }
  const shapes = normalizedShapes(rawShapes(doc)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
  return { ...common, kind, shapes }
}

/** Pictures a draft or a publication may show. */
export function nativeAssets(project: Project) {
  // A web page names them in its own source.
  if (project.kind === 'html' || project.kind === 'react') return new Set(Object.values(project.files).join('\n').match(/(?<=asset:)[a-f0-9]{64}\.(png|jpg|webp|gif)/g))
  if (project.kind === 'document') return assetsIn((describeNative(project) as Fields).blocks)
  if (project.kind !== 'board') return new Set<string>()
  // Read the addresses alone. One odd shape drawn by hand must not hide every picture from readers.
  return assetsIn(Array.from(boardItems(openNative(project)).values(), item => item.get('src')))
}

function rawShapes(doc: Y.Doc) {
  return Array.from(boardItems(doc), ([id, item]) => {
    check(item instanceof Y.Map && item.get('id') === id)
    const text = item.get('text')
    check(text instanceof Y.Text && text.toDelta().every((op: Fields) => typeof op.insert === 'string' && !op.attributes))
    return item.toJSON()
  })
}

export type NativeEdit =
  | { op: 'splice'; index: number; deleteCount: number; blocks: unknown[] }
  | { op: 'add'; shape: Partial<BoardShape> & Pick<BoardShape, 'id' | 'type'> }
  | { op: 'update'; id: string; changes: Partial<Omit<BoardShape, 'id' | 'type'>> }
  | { op: 'remove'; id: string }

// Existing children can only stay in their original order. Numeric slots refer to their old
// positions. Inserting and deleting the gaps keeps the Yjs identities of all retained children.
function reconcileChildren(parent: Y.XmlFragment, slots: (number | Y.XmlElement)[]) {
  let original = 0
  slots.forEach((slot, index) => {
    if (typeof slot !== 'number') return parent.insert(index, [slot])
    if (slot > original) parent.delete(index, slot - original)
    original = slot + 1
  })
  if (parent.length > slots.length) parent.delete(slots.length, parent.length - slots.length)
}

type Part = { block: Fields; parent?: number; child?: number }
type Group = { kind?: ListKind; parent?: number; retained: number; parts: Part[] }

function patchBlocks(doc: Y.Doc, edits: Fields[]) {
  const fragment = doc.getXmlFragment('default')
  const nodes = fragment.toArray()
  // Public indices count each list item, whereas the editor stores a list as one parent.
  const parts: Part[] = nodes.flatMap((node, parent) =>
    readBlocks([node]).map((block, child) => ({ block, parent, child })))
  const before = parts.map(part => part.block)
  edits.forEach((edit, step) => locate('changes[' + step + ']', () => {
    check(edit.op === 'splice', '修改文档请用 {"op":"splice","index":0,"deleteCount":0,"blocks":[]}，收到 op ' + shown(edit.op) + '。')
    only(edit, 'op', 'index', 'deleteCount', 'blocks')
    const index = locate('index', () => integer(edit.index, 0, parts.length))
    const count = locate('deleteCount', () => integer(edit.deleteCount, 0, parts.length - index))
    const inserted = list(edit.blocks)
    writeBlocks(inserted)
    parts.splice(index, count, ...inserted.map(value => ({ block: fields(value) })))
  }))
  uniqueReviewIds(parts.map(part => part.block), before)
  if (!parts.length) parts.push({ block: { type: 'paragraph', text: '' } })

  const groups: Group[] = []
  const keep = new Map<number, Group>()
  for (const part of parts) {
    const type = part.block.type
    const kind = type === 'bullet' || type === 'number' || type === 'task' ? type : undefined
    let group = groups.at(-1)
    if (!kind || group?.kind !== kind || part.block.start !== undefined ||
      (group.parent !== undefined && part.parent !== undefined && group.parent !== part.parent)) {
      // Joining two surviving lists by reparenting would drop one side's comment anchors.
      if (kind === 'number' && group?.kind === 'number' && part.block.start === undefined) {
        part.block = { ...part.block, start: number(group.parts[0].block.start, 1) + group.parts.length }
      }
      group = { kind, parts: [], retained: 0 }
      groups.push(group)
    }
    group.parts.push(part)
    if (part.parent !== undefined) {
      group.parent = part.parent
      // A split list cannot keep the same Yjs parent on both sides. Retain the larger side.
      group.retained++
      if ((keep.get(part.parent)?.retained ?? 0) < group.retained) keep.set(part.parent, group)
    }
  }
  const slots = groups.map(group => {
    const { parent, kind, parts } = group
    if (parent === undefined || keep.get(parent) !== group) return writeBlocks(parts.map(p => p.block))[0]
    if (kind) {
      const node = nodes[parent] as Y.XmlElement
      const start = parts[0].block.start ?? 1
      if (kind === 'number' && start !== (node.getAttribute('start') ?? 1)) {
        const numbered: Y.XmlElement<{ start: number }> = node
        numbered.setAttribute('start', integer(start, 1, Number.MAX_SAFE_INTEGER))
      }
      reconcileChildren(node, parts.map(p => p.child ?? listItem(p.block, kind, 0)))
    }
    return parent
  })
  reconcileChildren(fragment, slots)
}

const labelPixels = { s: 14, m: 18, l: 26, xl: 38 }
/** Room for words, matching the padding of each shape in the editor. */
function labelRoom({ type, w, h }: BoardShape) {
  const sides: { [type: string]: number } = { diamond: .22, star: .22, triangle: .2, hexagon: .13, cloud: .13, ellipse: .13 }
  const edge = type === 'note' ? 17 : type === 'text' ? 4 : 11
  return { width: w - 2 * (sides[type] ? w * sides[type] : edge), height: type === 'triangle' ? h - w * .34 - 6 : h - 2 * edge }
}

/** Layout mistakes an author cannot see in JSON. Sizes are estimates, so these are hints and never block a save. */
export function boardWarnings(composition: unknown): string[] {
  const { kind, shapes } = describeNative(composeNative(composition)) as { kind: string; shapes: BoardShape[] }
  if (kind !== 'board') return []
  const found: string[] = [], name = (shape: BoardShape) => JSON.stringify(shape.id)
  const boxes = shapes.filter(shape => !isConnector(shape) && shape.type !== 'frame' && shape.type !== 'pen' && !shape.rotation)
  for (const shape of boxes) {
    if (!shape.text || shape.type === 'icon') continue
    const size = labelPixels[shape.size ?? 'm'] * (shape.type === 'text' ? 1.25 : 1), room = labelRoom(shape)
    const lines = shape.text.split('\n').reduce((sum, line) => {
      const width = Array.from(line).reduce((total, char) => total + (/[\u2e80-\uffff]/.test(char) ? 1 : .56), 0) * size
      return sum + Math.max(1, Math.ceil(width / Math.max(size, room.width)))
    }, 0)
    if (lines * size * 1.4 > room.height + size * .4) {
      found.push(name(shape) + ' 的文字约需 ' + lines + ' 行，放不下。请加宽、加高或缩短文字。')
    }
  }
  const solid = boxes.filter(shape => shape.type !== 'text' && shape.type !== 'icon')
  solid.forEach((a, index) => solid.slice(index + 1).forEach(b => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
    const [inner, outer] = a.w * a.h < b.w * b.h ? [a, b] : [b, a], small = inner.w * inner.h
    // A shape wholly inside a much larger, empty one is deliberate. Words in the middle would be covered.
    if (w <= 0 || h <= 0 || w * h < small * .04 || w * h > small * .98 && outer.w * outer.h > small * 3 && !outer.text) return
    found.push(name(a) + ' 和 ' + name(b) + ' 重叠。')
  }))
  for (const line of shapes) {
    if (!isConnector(line) || line.bend || !line.from || !line.to) continue
    const crossed = solid.find(box => {
      if (box.id === line.from || box.id === line.to) return false
      // Clip the segment against the box, ignoring a graze along its border.
      let enter = 0, leave = 1
      for (const [start, delta, low, high] of [[line.x, line.w, box.x + 8, box.x + box.w - 8], [line.y, line.h, box.y + 8, box.y + box.h - 8]]) {
        if (!delta) { if (start <= low || start >= high) return false; continue }
        const a = (low - start) / delta, b = (high - start) / delta
        enter = Math.max(enter, Math.min(a, b))
        leave = Math.min(leave, Math.max(a, b))
      }
      return enter < leave
    })
    if (crossed) found.push('连线 ' + name(line) + ' 穿过 ' + name(crossed) + '。请移动图形或填写 bend。')
  }
  return found.slice(0, 12)
}

const excerpt = (nodes: { toString(): string }[]) =>
  nodes.map(String).join(' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120)

const percent = (value: unknown) => Math.round(Number(value) * 100) + '%'

/** The top-level block that holds a stored position, counted the way an author counts them. */
function blockPlace(doc: Y.Doc, position: unknown): Fields | undefined {
  const fragment = doc.getXmlFragment('default')
  const relative = Y.decodeRelativePosition(Uint8Array.from(atob(String(position)), c => c.charCodeAt(0)))
  const absolute = Y.createAbsolutePositionFromRelativePosition(relative, doc)
  if (!absolute) return
  // Climb to the top-level node, remembering the list item on the way.
  let node: Y.AbstractType<any> | null = absolute.type, child: unknown
  if (node === fragment) node = fragment.get(absolute.index) as Y.XmlElement
  // A position can also stand between the items of a list.
  else if (node instanceof Y.XmlElement && Object.values(listNames).some(name => name === (node as Y.XmlElement).nodeName)) child = node.get(absolute.index)
  while (node && node.parent !== fragment) { child = node; node = node.parent as Y.AbstractType<any> | null }
  const nodes = fragment.toArray(), top = nodes.findIndex(item => item === node)
  if (top < 0) return
  const isList = (item: unknown) => item instanceof Y.XmlElement && Object.values(listNames).some(name => name === item.nodeName)
  const size = (item: typeof nodes[number]) => isList(item) ? (item as Y.XmlElement).length : 1
  const element = nodes[top] as Y.XmlElement, block = nodes.slice(0, top).reduce((sum, item) => sum + size(item), 0)
  if (isReviewType(element.nodeName)) {
    const { id, question, claim, title, alt, name } = stored(element.nodeName, element.getAttributes())
    return { block, type: element.nodeName, id, text: question ?? claim ?? title ?? alt ?? name }
  }
  const row = isList(element) ? Math.max(0, element.toArray().findIndex(item => item === child)) : 0
  return { block: block + row, text: excerpt([isList(element) ? element.get(row) : element]) }
}

/** Browsers store comment positions as opaque references. Name the same block or shape an author can edit. */
export function commentPlace(project: Project, anchor?: string): Fields | undefined {
  if (!anchor) return
  const view = /^view:([\d.]+),([\d.]+)$/.exec(anchor)
  if (view) return { screen: '可见区域从左 ' + Math.round(+view[1]) + '%、从上 ' + Math.round(+view[2]) + '%' }
  if (!anchor.startsWith('ink:1:')) return { quote: anchor }
  try {
    const place = JSON.parse(anchor.slice(6)) as Fields
    if (place.kind === 'element') return { ...(place.page !== undefined && { page: place.page }), ...(place.source !== undefined && { source: place.source }), element: place.selector, text: place.text, ...(typeof place.quote === 'string' && { quote: place.quote }),
      ...(place.w !== undefined && !(place.x === 0 && place.y === 0 && place.w === 1 && place.h === 1) && { area: '在这个元素里，从左 ' + percent(place.x) + ' 到 ' + percent(Number(place.x) + Number(place.w)) + '，从上 ' + percent(place.y) + ' 到 ' + percent(Number(place.y) + Number(place.h)), ...(typeof place.covers === 'string' && { covers: place.covers }) }) }
    const quote = typeof place.quote === 'string' ? { quote: place.quote } : typeof place.covers === 'string' ? { covers: place.covers } : {}
    if (project.kind !== 'document' && project.kind !== 'board' || place.epoch !== nativeData(project).epoch) return { ...quote, removed: true }
    const doc = openNative(project)
    if (project.kind === 'board') {
      if (!place.id) {
        const [x, y, w, h] = [place.x, place.y, place.w, place.h].map(value => Math.round(Number(value)))
        if (place.w === undefined) return { x, y }
        const shapes = rawShapes(doc).filter(({ x: left, y: top, w: width, h: height }) => { const cx = left + width / 2, cy = top + height / 2; return cx >= x && cx <= x + w && cy >= y && cy <= y + h })
        return { area: { x, y, w, h }, shapes: shapes.map(shape => shape.id).slice(0, 30), ...quote }
      }
      const shape = rawShapes(doc).find(item => item.id === place.id)
      return shape ? { shape: shape.id, type: shape.type, text: shape.text } : { shape: place.id, removed: true }
    }
    const from = blockPlace(doc, place.position)
    if (place.kind !== 'area') return from ? { ...from, ...(!isReviewType(from.type) && quote) } : { ...quote, removed: true }
    const to = blockPlace(doc, place.end), first = from ?? to
    if (!first) return { ...quote, removed: true }
    // The frame can hold part of a block, which matters for a picture or a chart.
    const whole = place.x === 0 && place.y === 0 && place.w === 1 && place.h === 1
    return { ...first, ...(to && to.block !== first.block && { toBlock: to.block }), ...quote,
      ...(!whole && { area: '从左 ' + percent(place.x) + ' 到 ' + percent(Number(place.x) + Number(place.w)) + '，从第一段的 ' + percent(place.y) + ' 高处到最后一段的 ' + percent(place.h) + ' 高处' }) }
  } catch { return { removed: true } }
}

// Replace only the edited range so another author's insertions can survive a disconnected edit.
export function editLabel(item: Y.Map<unknown>, value: string) {
  const text = item.get('text')
  if (!(text instanceof Y.Text)) return
  const old = text.toString()
  if (old === value) return
  let start = 0
  let end = 0
  const length = Math.min(old.length, value.length)
  while (start < length && old[start] === value[start]) start++
  if (start > 0 && /[\uD800-\uDBFF]/.test(old[start - 1])) start--
  while (end < length - start && old.at(-end - 1) === value.at(-end - 1)) end++
  if (end > 0 && /[\uDC00-\uDFFF]/.test(old.at(-end)!)) end--
  item.doc?.transact(() => {
    if (old.length - end > start) text.delete(start, old.length - start - end)
    if (value.length - end > start) text.insert(start, value.slice(start, value.length - end))
  })
}

function patchShapes(doc: Y.Doc, edits: Fields[]) {
  const items = boardItems(doc)
  const values = new Map<string, Fields>(rawShapes(doc).map(shape => [shape.id, shape]))
  const dirty = new Set<string>()
  edits.forEach((edit, step) => locate('changes[' + step + ']', () => {
    if (edit.op === 'add') {
      only(edit, 'op', 'shape')
      const shape = fields(edit.shape)
      const id = string(shape.id, true)
      check(!values.has(id), '白板图形编号重复。')
      normalizedShapes([shape], true)
      values.set(id, shape)
      dirty.add(id)
      return
    }
    check(edit.op === 'update' || edit.op === 'remove', '修改白板的 op 可用 add、update、remove，' + received(edit.op) + '。')
    const id = string(edit.id, true)
    const current = values.get(id)
    check(current, '没有编号为 ' + shown(id) + ' 的图形。')
    if (edit.op === 'remove') {
      only(edit, 'op', 'id')
      values.delete(id)
      items.delete(id)
    } else {
      only(edit, 'op', 'id', 'changes')
      const patch = fields(edit.changes)
      check(!('id' in patch || 'type' in patch), '不能更改已有图形的编号或种类。')
      const next = { ...current, ...patch }
      normalizedShapes([next], true)
      values.set(id, next)
      dirty.add(id)
    }
  }))
  for (const shape of normalizedShapes([...values.values()])) {
    if (!dirty.has(shape.id)) continue
    const item = items.get(shape.id)
    if (!item) addShape(items, shape)
    else for (const [field, value] of Object.entries(shape)) {
      const prior = item.get(field)
      if (field === 'text') editLabel(item, string(value))
      else if (value !== prior && (field !== 'points' || JSON.stringify(prior) !== JSON.stringify(value))) item.set(field, value)
    }
  }
}

/** Apply a batch to a private copy of a live document. Broadcast the delta only after saving the draft. */
export function patchNative(project: Project, changes: unknown): { draft: Project; delta?: Uint8Array } {
  validateNative(project)
  const batch = list(changes)
  check(batch.length > 0 && batch.length <= 64, '每次可以修改 1 到 64 项。')
  const doc = openNative(project)
  let delta: Uint8Array | undefined
  doc.on('update', update => { delta = update })
  doc.transact(() => {
    if (project.kind === 'document') patchBlocks(doc, batch.map(fields))
    else patchShapes(doc, batch.map(fields))
  })
  const draft = delta ? saveNative(project, doc) : project
  if (!parseProject(draft)) throw new RangeError('文档或白板不能超过 768 KiB。')
  return { draft, delta }
}
