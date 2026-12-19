import * as Y from 'yjs'
import { parseProject, validateProject, type Project } from './domain.ts'

export type BoardShape = {
  id: string
  type: 'note' | 'text' | 'rect' | 'ellipse' | 'arrow' | 'pen'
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
  order?: number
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
  if (!value) throw new Error(message)
}

function fields(value: unknown): Fields {
  check(value && typeof value === 'object' && !Array.isArray(value), '请填写 JSON 对象。')
  return value as Fields
}

function only(item: Fields, ...allowed: string[]) {
  const extra = Object.keys(item).find(key => !allowed.includes(key))
  check(extra === undefined, '无法识别字段 ' + extra + '。')
}

function list(value: unknown): unknown[] {
  check(Array.isArray(value), '请填写数组。')
  return value
}

function string(value: unknown, nonempty = false): string {
  check(typeof value === 'string' && (!nonempty || value.trim()), '请检查文字内容。')
  return value
}

function number(value: unknown, fallback?: number) {
  if (value === undefined && fallback !== undefined) return fallback
  check(typeof value === 'number' && Number.isFinite(value), '请填写有效数字。')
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

const marks = ['bold', 'italic', 'underline', 'strike', 'code']
const linkDefaults = { target: '_blank', rel: 'noopener noreferrer nofollow', class: null, title: null }

function href(value: unknown) {
  const address = string(value, true)
  const url = URL.parse(address)
  check(url && ['http:', 'https:', 'mailto:'].includes(url.protocol), '请使用网页或邮件地址。')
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
    only(run, 'text', 'marks', 'href')
    const attributes: Fields = {}
    if (run.href !== undefined) attributes.link = { href: href(run.href), ...linkDefaults }
    for (const mark of run.marks === undefined ? [] : list(run.marks)) {
      check(typeof mark === 'string' && marks.includes(mark) && !(mark in attributes), '请检查文字样式。')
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

function writeBlocks(input: unknown, depth = 0): Y.XmlElement[] {
  check(depth < 32, '请减少列表或引用的嵌套层数。')
  const blocks: Y.XmlElement[] = []
  let current: { type: ListKind; items: Y.XmlElement[]; start: number } | undefined
  function flush() {
    if (!current) return
    const { type, items, start } = current
    blocks.push(element(listNames[type], items, type === 'number' ? { start } : {}))
    current = undefined
  }
  for (const value of list(input)) {
    const block = fields(value)
    const type = block.type
    if (type === 'bullet' || type === 'number' || type === 'task') {
      if (type !== current?.type || block.start !== undefined) {
        flush()
        current = { type, items: [], start: integer(block.start, 1, Number.MAX_SAFE_INTEGER, 1) }
      }
      current.items.push(listItem(block, type, depth))
      continue
    }
    flush()
    if (type === 'paragraph' || type === 'heading') {
      only(block, 'type', 'text', ...(type === 'heading' ? ['level'] : []))
      blocks.push(element(type, inline(block.text), type === 'heading' ? { level: integer(block.level, 1, 6, 1) } : {}))
    } else if (type === 'embed') {
      only(block, 'type', 'html', 'height')
      blocks.push(element('embed', [], { html: string(block.html, true), height: integer(block.height, 80, 1600, 220) }))
    } else if (type === 'quote') {
      only(block, 'type', 'blocks')
      const quote = writeBlocks(block.blocks, depth + 1)
      check(quote.length, '请填写引用内容。')
      blocks.push(element('blockquote', quote))
    } else if (type === 'code') {
      only(block, 'type', 'text', 'language')
      const attrs: Record<string, string> = block.language === undefined ? {} : { language: string(block.language) }
      blocks.push(element('codeBlock', inline(string(block.text)), attrs))
    } else {
      check(type === 'divider', '无法识别文档内容类型。')
      only(block, 'type')
      blocks.push(element('horizontalRule'))
    }
  }
  flush()
  return blocks
}
function readInline(parent: Y.XmlElement): string | Fields[] {
  const runs: Fields[] = []
  for (const node of parent.toArray()) {
    if (node instanceof Y.XmlElement) {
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

function readBlocks(nodes: ReturnType<Y.XmlFragment['toArray']>, depth = 0): Fields[] {
  check(depth < 32)
  const blocks: Fields[] = []
  for (const node of nodes) {
    check(node instanceof Y.XmlElement)
    const type = node.nodeName, attrs: Fields = node.getAttributes()
    if (type === 'paragraph' || type === 'heading') {
      only(attrs, ...(type === 'heading' ? ['level'] : []))
      blocks.push({ type, ...attrs, text: readInline(node) })
    } else if (type === 'embed' || type === 'horizontalRule') {
      check(!node.length)
      only(attrs, ...(type === 'embed' ? ['html', 'height'] : []))
      blocks.push({ type: type === 'embed' ? type : 'divider', ...attrs })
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
        only(first.getAttributes())
        const block: Fields = { type: kind, text: readInline(first), ...itemAttrs }
        if (kind === 'number' && !index) block.start = attrs.start ?? 1
        if (rest.length) block.children = readBlocks(rest, depth + 1)
        blocks.push(block)
      })
    }
  }
  return blocks
}

function normalizedShapes(input: unknown, deferLinks = false): BoardShape[] {
  const ids = new Map<string, BoardShape>()
  const values = list(input)
  const shapes = values.map((value, index) => {
    const raw = fields(value)
    const { type } = raw
    check(type === 'text' || type === 'note' || type === 'rect' || type === 'ellipse' ||
      type === 'pen' || type === 'arrow', '无法识别白板图形。')
    only(raw, 'type', 'id', 'x', 'y', 'w', 'h', 'order', 'color', 'text',
      ...(type === 'pen' ? ['points'] : type === 'arrow' ? ['from', 'to'] : []))
    const id = raw.id === undefined ? crypto.randomUUID() : string(raw.id, true)
    check(!ids.has(id), '白板图形编号重复。')
    const color = raw.color === undefined ? (type === 'note' ? '#ca871c' : '#293c36') : string(raw.color)
    check(/^#[a-f0-9]{6}$/i.test(color), '请填写六位十六进制颜色值。')
    const text = raw.text === undefined ? '' : string(raw.text)
    check(!text || (type !== 'pen' && type !== 'arrow'), '请用文字图形标注画笔或箭头。')
    const shape: BoardShape = { type, id, text, color, order: number(raw.order, index), x: 0, y: 0, w: 0, h: 0 }
    ids.set(id, shape)
    if (type === 'arrow') {
      if (raw.from !== undefined) shape.from = string(raw.from, true)
      if (raw.to !== undefined) shape.to = string(raw.to, true)
      if (deferLinks) for (const field of ['x', 'y', 'w', 'h']) if (raw[field] !== undefined) number(raw[field])
      check(!shape.from || shape.from !== shape.to, '箭头需要两个不同的端点。')
      return shape
    }
    shape.x = number(raw.x)
    shape.y = number(raw.y)
    if (type === 'pen') {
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
    const [w, h] = type === 'note' ? [192, 162] : type === 'text' ? [220, 48] : [176, 110]
    shape.w = number(raw.w, w)
    shape.h = number(raw.h, h)
    check(shape.w > 0 && shape.h > 0, '图形宽高必须大于零。')
    return shape
  })
  if (deferLinks) return shapes
  // Resolve after indexing every item. An arrow can precede either endpoint in drawing order.
  function endpoint(id?: string) {
    if (!id) return
    const target = ids.get(id)
    check(target && target.type !== 'arrow' && target.type !== 'pen', '箭头端点需要指向便签、文字或图形。')
    return { x: target.x + target.w / 2, y: target.y + target.h / 2 }
  }
  shapes.forEach((shape, i) => {
    if (shape.type !== 'arrow') return
    const raw = fields(values[i])
    const from = endpoint(shape.from), to = endpoint(shape.to)
    shape.x = number(raw.x, from?.x)
    shape.y = number(raw.y, from?.y)
    shape.w = number(raw.w, to && to.x - shape.x)
    shape.h = number(raw.h, to && to.y - shape.y)
  })
  return shapes
}
function validateNative(project: Project): asserts project is Project & {kind: 'board' | 'document'} {
  check(project.kind === 'board' || project.kind === 'document', '请选择文档或白板。')
  check(parseProject(project), '请检查标题和文件。文档或白板最多 32 个文件，合计 768 KiB。')
  const [problem] = validateProject(project)
  check(!problem, problem)
}

/** Build an editable draft from JSON. The result has a new collaboration history. */
export function composeNative(input: unknown): Project {
  const data = fields(input)
  const { kind } = data
  check(kind === 'board' || kind === 'document', '请选择文档或白板。')
  only(data, 'title', 'kind', 'manifest', 'files', kind === 'document' ? 'blocks' : 'shapes')
  const title = string(data.title, true)
  const entry = kind + '.json'
  let draft: Project
  if (kind === 'board') {
    draft = createBoard(normalizedShapes(data.shapes), title)
  } else {
    const doc = new Y.Doc()
    const blocks = writeBlocks(data.blocks)
    doc.getXmlFragment('default').insert(0, blocks.length ? blocks : [element('paragraph')])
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
  check([...doc.share.keys()].every(k => k === root))
  if (kind === 'document') {
    const blocks = readBlocks(doc.getXmlFragment(root).toArray())
    return { ...common, kind, blocks }
  }
  const shapes = normalizedShapes(rawShapes(doc)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
  return { ...common, kind, shapes }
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
  for (const edit of edits) {
    check(edit.op === 'splice', '请用 splice 修改文档。')
    only(edit, 'op', 'index', 'deleteCount', 'blocks')
    const index = integer(edit.index, 0, parts.length)
    const count = integer(edit.deleteCount, 0, parts.length - index)
    const inserted = list(edit.blocks)
    writeBlocks(inserted)
    parts.splice(index, count, ...inserted.map(value => ({ block: fields(value) })))
  }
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
  for (const edit of edits) {
    if (edit.op === 'add') {
      only(edit, 'op', 'shape')
      const shape = fields(edit.shape)
      const id = string(shape.id, true)
      check(!values.has(id), '白板图形编号重复。')
      normalizedShapes([shape], true)
      values.set(id, shape)
      dirty.add(id)
      continue
    }
    check(edit.op === 'update' || edit.op === 'remove', '请用 add、update 或 remove 修改白板。')
    const id = string(edit.id, true)
    const current = values.get(id)
    check(current, '请检查图形编号。')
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
  }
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
