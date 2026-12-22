import { cellProblem, readReviewBlock, type Cell, type Chart, type Column, type ReviewType } from '../../../../src/review.ts'
import { parseCsv, recordsFromCsv } from '../../../../src/csv.ts'

/** What a form holds. It is close to the stored JSON but may be unfinished: a number can still be "1." or "abc". */
type Extra = Record<string, unknown>
export type Value = Cell | string
export type Row = { key: string; id?: string; cells: Record<string, Value>; extra?: Extra }
export type Mode = 'none' | 'text' | 'image' | 'html'
export type PictureDraft = { mode: Mode; label: string; text: string; image: string; html: string; extra: Extra }
export type OptionDraft = { key: string; id: string; label: string; note: string; picture: PictureDraft }
export type GalleryDraft = { id: string; question: string; options: OptionDraft[]; recommend: string; extra: Extra }
export type CheckDraft = {
  id: string; claim: string; by: string; design: string; compare: 'none' | 'design' | 'own'
  before: PictureDraft; after: PictureDraft; evidence: string; reason: string; extra: Extra
}
export type Series = { key: string; name: string }
export type ChartDraft = { id: string; title: string; form: string; unit: string; note: string; series: Series[]; rows: Row[]; extra: Extra }
export type ColumnDraft = { key: string; id: string; label: string; type: Column['type']; options?: string[]; editable?: boolean; total?: Column['total'] }
export type RecordsDraft = { id: string; title: string; columns: ColumnDraft[]; rows: Row[]; extra: Extra }
export type ImageDraft = { src: string; alt: string; caption: string; width: string; extra: Extra }
export type NotesDraft = { text: string; extra: Extra }
/** Files and live data are edited on their own surfaces. Here they only get the advanced view. */
export type Drafts = { gallery: GalleryDraft; check: CheckDraft; chart: ChartDraft; records: RecordsDraft; image: ImageDraft; notes: NotesDraft; file: Extra; live: Extra }
export type FormType = keyof Drafts
export type Draft = Drafts[FormType]
export type Errors = Record<string, string>

export const limits = { options: 8, series: 6, points: 400, columns: 20, rows: 500, choices: 30 }
export const fresh = (prefix: string) => prefix + Math.random().toString(36).slice(2, 8)

/* ---- stored JSON to form ---- */

class Shape extends Error {}
const fail = (message: string): never => { throw new Shape(message) }
function object(value: unknown, name: string): Extra {
  if (value === undefined) return {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Shape(name + ' 应该是一组用 { } 括起来的内容。')
  return value as Extra
}
function list(value: unknown, name: string): unknown[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Shape(name + ' 应该是一个用 [ ] 括起来的列表。')
  return value
}
function words(value: unknown, name: string): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string' && typeof value !== 'number') throw new Shape(name + ' 应该是一段文字。')
  return String(value)
}
function cell(value: unknown, name: string): Value {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return value as Value
  throw new Shape(name + ' 只能填文字、数字、true、false 或 null。')
}
function rest(item: Extra, ...known: string[]): Extra {
  return Object.fromEntries(Object.entries(item).filter(([key]) => !known.includes(key)))
}

export function picture(value: unknown, name: string, fallback: Mode, ...skip: string[]): PictureDraft {
  const item = object(value, name)
  const mode: Mode = item.image !== undefined ? 'image' : item.html !== undefined ? 'html' : item.text !== undefined ? 'text' : fallback
  // Two kinds at once is a mistake the check must still see, so the unused ones stay in extra.
  const extra = rest(item, 'label', 'text', 'image', 'html', ...skip)
  for (const kind of ['text', 'image', 'html']) if (kind !== mode && item[kind] !== undefined) extra[kind] = item[kind]
  return { mode, extra, label: words(item.label, name + '.label'), text: mode === 'text' ? words(item.text, name + '.text') : '',
    image: mode === 'image' ? words(item.image, name + '.image') : '', html: mode === 'html' ? words(item.html, name + '.html') : '' }
}

export const newOption = (): OptionDraft => ({ key: fresh('k'), id: fresh('o'), label: '', note: '', picture: picture({}, '', 'text') })

const readers: { [T in FormType]: (data: Extra) => Drafts[T] } = {
  gallery: data => ({
    id: words(data.id, 'id'), question: words(data.question, 'question'), recommend: words(data.recommend, 'recommend'),
    options: list(data.options, 'options').map((value, index) => {
      const name = 'options 的第 ' + (index + 1) + ' 项', item = object(value, name)
      // Peers remember choices by this id, so it is carried through untouched.
      return { key: fresh('k'), id: words(item.id, name + ' 的 id'), label: words(item.label, name + ' 的 label'), note: words(item.note, name + ' 的 note'),
        picture: { ...picture(item, name, 'text', 'id', 'note', 'label'), label: '' } }
    }),
    extra: rest(data, 'id', 'question', 'recommend', 'options'),
  }),
  check: data => data.design !== undefined && data.before !== undefined ? fail('design 和 before 只能填一个。') : ({
    id: words(data.id, 'id'), claim: words(data.claim, 'claim'), by: data.by === undefined ? 'person' : words(data.by, 'by'),
    design: words(data.design, 'design'), compare: data.design !== undefined ? 'design' : data.before !== undefined ? 'own' : 'none',
    before: picture(data.before, 'before', 'none'), after: picture(data.after, 'after', 'none'),
    evidence: words(data.evidence, 'evidence'), reason: words(data.reason, 'reason'),
    extra: rest(data, 'id', 'claim', 'by', 'design', 'before', 'after', 'evidence', 'reason'),
  }),
  chart: data => {
    const x = list(data.x, 'x').map(value => words(value, 'x'))
    const series = list(data.series, 'series').map((value, index) => {
      const name = 'series 的第 ' + (index + 1) + ' 组', item = object(value, name), values = list(item.values, name + ' 的 values')
      if (values.length !== x.length) throw new Shape(name + '有 ' + values.length + ' 个值，横轴 x 有 ' + x.length + ' 项。两边要一样多，缺数据的位置写 null。')
      const extra = rest(item, 'name', 'values')
      if (Object.keys(extra).length) throw new Shape(name + '里有不认识的字段 ' + Object.keys(extra).join('、') + '。')
      return { key: 's' + index, name: words(item.name, name + ' 的 name'), values: values.map(entry => cell(entry, name + ' 的 values')) }
    })
    return {
      id: words(data.id, 'id'), title: words(data.title, 'title'), form: data.form === undefined ? 'line' : words(data.form, 'form'),
      unit: words(data.unit, 'unit'), note: words(data.note, 'note'), series: series.map(({ key, name }) => ({ key, name })),
      rows: x.map((label, row) => ({ key: fresh('k'), cells: { x: label, ...Object.fromEntries(series.map(item => [item.key, item.values[row]])) } })),
      extra: rest(data, 'id', 'title', 'form', 'unit', 'note', 'x', 'series'),
    }
  },
  records: data => {
    const columns = list(data.columns, 'columns').map((value, index): ColumnDraft => {
      const name = 'columns 的第 ' + (index + 1) + ' 列', item = object(value, name), id = words(item.id, name + ' 的 id')
      const extra = rest(item, 'id', 'label', 'type', 'options', 'editable', 'total')
      if (Object.keys(extra).length) throw new Shape(name + '里有不认识的字段 ' + Object.keys(extra).join('、') + '。')
      return { key: 'c' + index + ':' + id, id, label: item.label === undefined ? id : words(item.label, name + ' 的 label'),
        type: (item.type ?? 'text') as Column['type'],
        ...item.options !== undefined && { options: list(item.options, name + ' 的 options').map(option => words(option, name + ' 的 options')) },
        ...item.editable !== undefined && { editable: item.editable as boolean }, ...item.total !== undefined && { total: item.total as Column['total'] } }
    })
    const rows = list(data.rows, 'rows').map((value, index): Row => {
      const name = 'rows 的第 ' + (index + 1) + ' 行', item = object(value, name)
      const cells = Object.fromEntries(columns.filter(column => item[column.id] !== undefined).map(column => [column.key, cell(item[column.id], name + ' 的 ' + column.id)]))
      return { key: fresh('k'), id: words(item.id, name + ' 的 id'), cells, extra: rest(item, 'id', ...columns.map(column => column.id)) }
    })
    return { id: words(data.id, 'id'), title: words(data.title, 'title'), columns, rows, extra: rest(data, 'id', 'title', 'columns', 'rows') }
  },
  image: data => ({ src: words(data.src, 'src'), alt: words(data.alt, 'alt'), caption: words(data.caption, 'caption'), width: words(data.width, 'width'),
    extra: rest(data, 'src', 'alt', 'caption', 'width') }),
  notes: data => ({ text: words(data.text, 'text'), extra: rest(data, 'text') }),
  file: data => data,
  live: data => data,
}

export function fromData<T extends FormType>(type: T, value: unknown): Drafts[T] {
  const data = object(value === undefined ? null : value, '最外层')
  if (data.type !== undefined && data.type !== type) throw new Shape('type 是 ' + JSON.stringify(data.type) + '，和这一块的种类不一样。删掉这一项即可。')
  return readers[type](rest(data, 'type'))
}

/* ---- form to stored JSON ---- */

const filled = (value: string) => value.trim() !== ''
const optional = (key: string, value: string): Extra => filled(value) ? { [key]: value } : {}

function writePicture(draft: PictureDraft): Extra {
  return { ...draft.extra, ...optional('label', draft.label), ...draft.mode === 'none' ? {} : { [draft.mode]: draft[draft.mode] } }
}

const plainNumber = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?$|^-?\.\d+$/
function toNumber(value: Value) {
  if (typeof value !== 'string') return value
  const text = value.trim()
  return !text ? null : plainNumber.test(text) || Number.isFinite(Number(text)) ? Number(text.replaceAll(',', '')) : value
}
export function toDate(value: string) {
  const [, year, month, day] = /^\s*(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?\s*$/.exec(value) ?? []
  return year ? [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-') : value
}
export const isTicked = (value: Value | undefined) => value === true || typeof value === 'string' && /^(?:true|yes|1|是|✓)$/i.test(value.trim())

/** The value as its column stores it. Text that does not fit stays as typed, so the check can point at it. */
export function stored(column: Pick<Column, 'type'>, value: Value | undefined): Cell | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (column.type === 'number') return toNumber(value) ?? undefined
  if (column.type === 'check') return isTicked(value) ? true : value === false || /^(?:false|no|0|否)$/i.test(String(value).trim()) ? false : value
  if (typeof value === 'boolean') return value ? '是' : '否'
  return column.type === 'date' ? toDate(String(value)) : String(value)
}
function writeColumn({ key: _, ...column }: ColumnDraft): Column { return column }
function writeRow(row: Row, columns: ColumnDraft[]) {
  const out: Record<string, unknown> = { ...row.extra, id: row.id }
  for (const column of columns) {
    const value = stored(column, row.cells[column.key])
    if (value !== undefined) out[column.id] = value
  }
  return out
}

/** A row nobody typed in is not a data point. */
export const isBlank = (row: Row) => Object.values(row.cells).every(value => value === undefined || value === null || String(value).trim() === '')

const writers: { [T in FormType]: (draft: Drafts[T]) => Extra } = {
  gallery: draft => ({
    ...draft.extra, id: draft.id, question: draft.question,
    options: draft.options.map(option => ({ id: option.id, label: option.label, ...optional('note', option.note), ...writePicture(option.picture) })),
    ...optional('recommend', draft.recommend),
  }),
  check: draft => ({
    ...draft.extra, id: draft.id, claim: draft.claim, by: draft.by,
    ...draft.compare === 'design' ? optional('design', draft.design) : {},
    ...draft.compare === 'own' && draft.before.mode !== 'none' ? { before: writePicture(draft.before) } : {},
    ...draft.after.mode === 'none' ? {} : { after: writePicture(draft.after) },
    ...optional('evidence', draft.evidence), ...optional('reason', draft.reason),
  }),
  chart: draft => {
    const rows = draft.rows.filter(row => !isBlank(row))
    return {
      ...draft.extra, id: draft.id, ...optional('title', draft.title), form: draft.form, x: rows.map(row => String(row.cells.x ?? '')),
      series: draft.series.map(item => ({ name: item.name, values: rows.map(row => toNumber(row.cells[item.key] ?? null)) })),
      ...optional('unit', draft.unit), ...optional('note', draft.note),
    }
  },
  records: draft => ({
    ...draft.extra, id: draft.id, ...optional('title', draft.title), columns: draft.columns.map(writeColumn),
    rows: draft.rows.map(row => writeRow(row, draft.columns)),
  }),
  image: draft => ({
    ...draft.extra, src: draft.src, alt: draft.alt, ...optional('caption', draft.caption),
    ...filled(draft.width) ? { width: toNumber(draft.width) } : {},
  }),
  notes: draft => ({ ...draft.extra, text: draft.text }),
  file: draft => draft,
  live: draft => draft,
}
export const toData = <T extends FormType>(type: T, draft: Drafts[T]): Extra => writers[type](draft)

/** A new table starts with blank lines to type into. Unused ones are dropped, unless other people are meant to fill them in. */
export function withoutSpares(data: Extra): Extra {
  const columns = data.columns as Column[], rows = data.rows as Extra[]
  return columns.some(column => column.editable) ? data : { ...data, rows: rows.filter(row => Object.keys(row).length > 1) }
}

/* ---- what is wrong, in words a person can act on ---- */

function need(errors: Errors, key: string, value: string, limit: number, missing: string, name: string) {
  if (!filled(value)) errors[key] = missing
  else if (value.length > limit) errors[key] = name + '最多 ' + limit + ' 个字，现在 ' + value.length + ' 个。'
}
function most(errors: Errors, key: string, value: string, limit: number, name: string) {
  if (value.length > limit) errors[key] = name + '最多 ' + limit + ' 个字，现在 ' + value.length + ' 个。'
}
function seen(errors: Errors, key: string, draft: PictureDraft) {
  if (draft.mode === 'text') need(errors, key, draft.text, 2000, '请写几句话，或换成图片。', '文字')
  if (draft.mode === 'image' && !draft.image) errors[key] = '请选一张图片。'
  if (draft.mode === 'html') need(errors, key, draft.html, 60_000, '请填写网页代码。', '网页代码')
  most(errors, key + '.label', draft.label, 80, '小标题')
}
const repeated = (values: string[]) => values.findIndex((value, index) => filled(value) && values.indexOf(value) !== index)

const cellWords: Record<Column['type'], string> = {
  number: '要填数字', check: '只能是勾选或不勾', select: '要从选项里挑一个', date: '日期请写成 2026-01-31', link: '请填以 http:// 或 https:// 开头的网址', text: '最多 500 个字',
}

const checks: { [T in FormType]: (draft: Drafts[T], errors: Errors) => void } = {
  gallery: (draft, errors) => {
    need(errors, 'question', draft.question, 200, '请写下要请人决定的问题。', '问题')
    if (draft.options.length < 2) errors.options = '至少要两个方案。'
    if (draft.options.length > limits.options) errors.options = '最多 ' + limits.options + ' 个方案。'
    draft.options.forEach((option, index) => {
      need(errors, 'options.' + index + '.label', option.label, 80, '给这个方案起个名称。', '名称')
      most(errors, 'options.' + index + '.note', option.note, 400, '说明')
      seen(errors, 'options.' + index + '.content', option.picture)
    })
  },
  check: (draft, errors) => {
    need(errors, 'claim', draft.claim, 300, '请写下要确认的事。', '要确认的事')
    if (draft.compare === 'design' && !draft.design) errors.design = '请选一个方案对比，或改选「不对照」。'
    if (draft.compare === 'own') seen(errors, 'before', draft.before)
    seen(errors, 'after', draft.after)
    most(errors, 'evidence', draft.evidence, 20_000, '证据')
    most(errors, 'reason', draft.reason, 400, '原因')
    if (draft.by === 'agent' && !filled(draft.evidence) && draft.after.mode === 'none') errors.evidence = '选了「已经验证过」就要附上证据：在这里贴核对结果，或在「实际结果」里放文字、图片。'
    if (draft.by === 'gap' && !filled(draft.reason)) errors.reason = '选了「没有验证」就要写明原因。'
  },
  chart: (draft, errors) => {
    most(errors, 'title', draft.title, 120, '标题')
    most(errors, 'unit', draft.unit, 20, '单位')
    most(errors, 'note', draft.note, 400, '说明')
    const rows = draft.rows.filter(row => !isBlank(row))
    if (!rows.length) errors.rows = '表格里至少要有一行数据。'
    if (rows.length > limits.points) errors.rows = '最多 ' + limits.points + ' 行，现在 ' + rows.length + ' 行。'
    if (!draft.series.length) errors.series = '至少要有一列数值。'
    if (draft.series.length > limits.series) errors.series = '最多 ' + limits.series + ' 列数值。'
    draft.series.forEach((item, index) => need(errors, 'series.' + index, item.name, 60, '给第 ' + (index + 1) + ' 列数值起个名称。', '名称'))
    const again = repeated(draft.series.map(item => item.name))
    if (again >= 0) errors['series.' + again] = '名称「' + draft.series[again].name + '」重复了。'
    draft.rows.forEach((row, number) => {
      if (isBlank(row)) return
      const at = 'cell.' + row.key + '.', label = String(row.cells.x ?? '')
      need(errors, at + 'x', label, 60, '第 ' + (number + 1) + ' 行缺少横轴的值。', '横轴的值')
      for (const item of draft.series) {
        const value = toNumber(row.cells[item.key] ?? null)
        if (value !== null && !(typeof value === 'number' && Number.isFinite(value)))
          errors[at + item.key] = '第 ' + (number + 1) + ' 行「' + item.name + '」要填数字，没有数据就留空。'
      }
    })
  },
  records: (draft, errors) => {
    most(errors, 'title', draft.title, 120, '标题')
    if (!draft.columns.length) errors.columns = '至少要有一列。'
    if (draft.columns.length > limits.columns) errors.columns = '最多 ' + limits.columns + ' 列。'
    if (draft.rows.length > limits.rows) errors.rows = '最多 ' + limits.rows + ' 行，现在 ' + draft.rows.length + ' 行。'
    for (const [index, column] of draft.columns.entries()) {
      const at = 'column.' + column.key
      need(errors, at, column.label, 60, '第 ' + (index + 1) + ' 列还没有名称。', '列名')
      if (column.type !== 'select') continue
      const options = column.options ?? []
      if (!options.length) errors[at + '.options'] = '「' + column.label + '」是单选列，请至少写一个选项。'
      else if (options.length > limits.choices) errors[at + '.options'] = '最多 ' + limits.choices + ' 个选项。'
      else if (options.some(option => option.length > 60)) errors[at + '.options'] = '每个选项最多 60 个字。'
      else if (repeated(options) >= 0) errors[at + '.options'] = '选项「' + options[repeated(options)] + '」写了两遍。'
    }
    draft.rows.forEach((row, number) => {
      for (const column of draft.columns) {
        const value = stored(column, row.cells[column.key])
        // A select column without options has its own message.
        if (value === undefined || column.type === 'select' && !column.options?.length) continue
        if (cellProblem(column, value)) errors['cell.' + row.key + '.' + column.key] = '第 ' + (number + 1) + ' 行「' + column.label + '」' + cellWords[column.type] + '。'
      }
    })
  },
  image: (draft, errors) => {
    if (!draft.src) errors.src = '请选一张图片。'
    need(errors, 'alt', draft.alt, 300, '请用一句话描述图片，看不见图片的人靠它了解内容。', '替代文字')
    most(errors, 'caption', draft.caption, 300, '图注')
    const width = toNumber(draft.width)
    if (width !== null && !(Number.isInteger(width) && Number(width) >= 80 && Number(width) <= 2400)) errors.width = '宽度填 80 到 2400 之间的整数，留空就用图片本来的大小。'
  },
  notes: (draft, errors) => need(errors, 'text', draft.text, 4000, '请写下备注内容。', '备注'),
  file: () => {},
  live: () => {},
}

export function problems<T extends FormType>(type: T, draft: Drafts[T]): Errors {
  const errors: Errors = {}
  checks[type](draft, errors)
  return errors
}

const names: Record<string, string> = {
  id: '内部编号', question: '问题', options: '方案', recommend: '推荐', claim: '要确认的事', by: '谁来判断', design: '对照的设计', before: '对照的设计', after: '实际结果',
  evidence: '证据', reason: '原因', height: '显示高度', columns: '列', rows: '行', title: '标题', form: '图表类型', x: '横轴', series: '数值列', unit: '单位', note: '说明',
  source: '数据来源名称', src: '图片', alt: '替代文字', caption: '图注', width: '宽度', text: '文字', name: '名称', values: '数值', label: '名称', total: '合计方式', type: '类型',
  editable: '允许修改', image: '图片', html: '网页片段',
}
/** The shared check speaks in field paths. This names the same place the way the form does. */
export function plain(message: string) {
  return message
    .replace(/^([a-z]+)\[(\d+)\](?:\.([A-Za-z0-9_-]+))?/, (_, field, index, part) => '第 ' + (Number(index) + 1) + ' 个' + (names[field] ?? field) + (part ? '的' + (names[part] ?? part) : ''))
    .replace(/^([a-z]+)(?:\.([a-z]+))? /, (all, field, part) => names[field] ? names[field] + (part ? '的' + (names[part] ?? part) : '') : all)
    .replace(/无法识别字段 (\S+?)。可用字段有 .*$/, '「高级」里有不认识的字段 $1，请删掉。')
    .replace(/请在 image、html、text 里选填一种。$/, '图片、网页片段、文字只能选一种。')
    .replace(/，收到 /, '，现在是 ')
}

/** The last word belongs to the check every other writer goes through. */
export function finish(type: ReviewType, data: Extra): { data: string } | { problem: string } {
  try {
    const { type: _, ...block } = readReviewBlock({ type, ...data })
    return { data: JSON.stringify(block) }
  } catch (error) { return { problem: plain((error as Error).message) } }
}

/* ---- the advanced view ---- */

/** Browsers word parse errors differently and do not always say where, so find the place here. */
export function jsonProblem(source: string): string {
  let at = 0
  const space = () => { while (/\s/.test(source[at] ?? '')) at++ }
  function string() {
    const found = /^"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/.exec(source.slice(at))
    if (!found) fail(source[at] === '"' ? '这段文字少了结尾的引号，或中间直接换了行。' : '这里应该是用英文引号括起来的名字。')
    else at += found[0].length
  }
  function value(): void {
    space()
    const open = source[at]
    if (open === '"') return string()
    if (open !== '{' && open !== '[') {
      const found = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(source.slice(at))
      if (!found) fail('这里应该是一个值，文字要用英文引号括起来。')
      else at += found[0].length
      return
    }
    const close = open === '{' ? '}' : ']'
    at++
    space()
    if (source[at] === close) { at++; return }
    for (;;) {
      space()
      if (source[at] === close) fail('最后一项后面多了一个逗号。')
      if (open === '{') {
        string()
        space()
        if (source[at] !== ':') fail('这里应该是英文冒号 :')
        at++
      }
      value()
      space()
      if (source[at] === close) { at++; return }
      if (source[at] !== ',') fail('这里应该是英文逗号 , 或 ' + close)
      at++
    }
  }
  try {
    value()
    space()
    if (at < source.length) fail('结束之后还有多余的内容。')
    return ''
  } catch (error) {
    const lines = source.slice(0, at).split('\n')
    return '第 ' + lines.length + ' 行第 ' + (lines[lines.length - 1].length + 1) + ' 个字附近：' + (error as Error).message
  }
}

export function parseRaw<T extends FormType>(type: T, source: string): { draft: Drafts[T] } | { problem: string } {
  const problem = jsonProblem(source)
  if (problem) return { problem }
  try { return { draft: fromData(type, JSON.parse(source)) } } catch (error) {
    if (error instanceof Shape) return { problem: error.message }
    throw error
  }
}

/* ---- spreadsheets ---- */

/** Cells copied from Excel, Numbers or Lark are tab separated. A cell with a line break arrives quoted. */
export function parseTable(source: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  const end = () => { row.push(field); field = '' }
  for (let at = 0; at < source.length; at++) {
    const char = source[at]
    if (quoted) {
      if (char !== '"') field += char
      else if (source[at + 1] === '"') { field += '"'; at++ }
      else quoted = false
    } else if (char === '"' && !field) quoted = true
    else if (char === '\t') end()
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[at + 1] === '\n') at++
      end(); rows.push(row); row = []
    } else field += char
  }
  if (field || row.length) { end(); rows.push(row) }
  return rows.filter(cells => cells.some(value => value.trim()))
}
const toCsv = (table: string[][]) => table.map(row => row.map(value => '"' + value.replaceAll('"', '""') + '"').join(',')).join('\n')

function width(table: string[][]) { return Math.max(0, ...table.map(row => row.length)) }
function within(count: number, limit: number, what: string) {
  if (count > limit) throw new Shape('最多 ' + limit + ' ' + what + '，这次有 ' + count + ' ' + what + '。表格没有改动。')
}

/** Replace the chart with a table that starts with its column names. */
export function chartTable(draft: ChartDraft, table: string[][]): ChartDraft {
  const [head, ...body] = table, columns = width(table)
  if (columns < 2 || !body.length) throw new Shape('需要至少两列和一行数据。第一行是名称，第一列是横轴。')
  within(columns - 1, limits.series, '列数值')
  within(body.length, limits.points, '行')
  const series = Array.from({ length: columns - 1 }, (_, index) => ({ key: draft.series[index]?.key ?? fresh('s'), name: (head[index + 1] ?? '').trim() }))
  return { ...draft, series, rows: body.map(row => ({ key: fresh('k'), cells: { x: (row[0] ?? '').trim(), ...Object.fromEntries(series.map((item, index) => [item.key, (row[index + 1] ?? '').trim()])) } })) }
}

/** Hands each old key out once. A file may repeat an id, and two lines on screen must never share a key. */
function once(known: { id?: string; key: string }[], prefix: string) {
  const keys = new Map(known.map(item => [item.id, item.key]))
  return (id: string) => {
    const key = keys.get(id) ?? fresh(prefix)
    keys.delete(id)
    return key
  }
}

/** Replace the table with CSV text. Matching columns keep their settings and known rows keep their ids. */
export function recordsTable(draft: RecordsDraft, source: string): RecordsDraft {
  const table = parseCsv(source)
  within(table[0]?.length ?? 0, limits.columns, '列')
  within(table.length - 1, limits.rows, '行')
  // A row added a moment ago has no id yet, so nothing can be matched to it.
  const old = draft.rows.filter(row => row.id).map(row => writeRow(row, draft.columns)) as NonNullable<Parameters<typeof recordsFromCsv>[2]>
  const result = recordsFromCsv(source, draft.columns.map(writeColumn), old)
  const columnKey = once(draft.columns, 'c'), rowKey = once(draft.rows, 'k')
  const columns = result.columns.map((column): ColumnDraft => ({ ...column, key: columnKey(column.id) }))
  return { ...draft, columns, rows: result.rows.map(({ id, ...values }) => ({ key: rowKey(id), id,
    cells: Object.fromEntries(columns.filter(column => values[column.id] !== undefined).map(column => [column.key, values[column.id] as Value])) })) }
}

/** A first row is a header when it names the columns, or when it is words above a column of numbers. */
function header(draft: RecordsDraft, [first, ...body]: string[][]) {
  const known = (name: string) => draft.columns.some(column => column.label === name.trim() || column.id === name.trim())
  const number = (value = '') => typeof toNumber(value) === 'number'
  const names = first.every(name => name.trim() && !number(name))
  const untouched = draft.columns.every(column => !column.label) && draft.rows.every(isBlank)
  return body.length > 0 && (first.every(known) || names && (untouched || first.some((_, at) => body.every(row => number(row[at])))))
}

/** Paste at (row, column). Row -1 is the header. A copied table with its own header replaces the whole table. */
export function pasteChart(draft: ChartDraft, row: number, column: number, table: string[][]): ChartDraft {
  const titled = table.length > 1 && table[0].slice(1).some(value => value.trim() && typeof toNumber(value) !== 'number')
  if (column === 0 && (row === -1 || row === 0 && titled)) return chartTable(draft, table)
  const series = [...draft.series], rows = [...draft.rows]
  within(column + width(table) - 1, limits.series, '列数值')
  while (series.length < column + width(table) - 1) series.push({ key: fresh('s'), name: '系列 ' + (series.length + 1) })
  const body = row === -1 ? table.slice(1) : table, first = Math.max(0, row)
  if (row === -1) table[0].forEach((name, index) => { series[column + index - 1] = { ...series[column + index - 1], name: name.trim() } })
  within(first + body.length, limits.points, '行')
  body.forEach((values, offset) => {
    const at = first + offset, target = rows[at] ?? { key: fresh('k'), cells: {} }, cells = { ...target.cells }
    values.forEach((value, index) => { cells[column + index === 0 ? 'x' : series[column + index - 1].key] = value.trim() })
    rows[at] = { ...target, cells }
  })
  return { ...draft, series, rows }
}

export const newRow = (): Row => ({ key: fresh('k'), id: fresh('r'), cells: {} })
export const newColumn = (label: string): ColumnDraft => { const id = fresh('c'); return { key: id, id, label, type: 'text' } }

export function pasteRecords(draft: RecordsDraft, row: number, column: number, table: string[][]): RecordsDraft {
  if (column === 0 && (row === -1 || row === 0 && header(draft, table))) return recordsTable(draft, toCsv(table))
  const columns = [...draft.columns], rows = [...draft.rows]
  within(column + width(table), limits.columns, '列')
  while (columns.length < column + width(table)) columns.push(newColumn('列 ' + (columns.length + 1)))
  const body = row === -1 ? table.slice(1) : table, first = Math.max(0, row)
  if (row === -1) table[0].forEach((name, index) => { columns[column + index] = { ...columns[column + index], label: name.trim() } })
  within(first + body.length, limits.rows, '行')
  body.forEach((values, offset) => {
    const at = first + offset, target = rows[at] ?? newRow(), cells = { ...target.cells }
    values.forEach((value, index) => {
      const known = columns[column + index]
      cells[known.key] = stored(known, value.trim()) ?? ''
      // A pasted choice that the column does not list yet becomes one of its options.
      if (known.type === 'select' && value.trim() && !known.options?.includes(value.trim()) && (known.options?.length ?? 0) < limits.choices)
        columns[column + index] = { ...known, options: [...known.options ?? [], value.trim()] }
    })
    rows[at] = { ...target, cells }
  })
  return { ...draft, columns, rows }
}

/** Changing a column's kind keeps what was typed and drops settings the new kind cannot have. */
export function retype(draft: RecordsDraft, key: string, type: Column['type']): RecordsDraft {
  const before = draft.columns.find(column => column.key === key)!
  const written = draft.rows.map(row => row.cells[key]).filter(value => value !== undefined && value !== null && value !== '')
  const { options: _, total, ...column } = before
  const after: ColumnDraft = { ...column, type, ...(total === 'count' || type === 'number' && total) && { total },
    ...type === 'select' && { options: before.options ?? [...new Set(written.map(value => String(stored({ type: 'text' }, value)).trim()))].filter(value => value && value.length <= 60).slice(0, limits.choices) } }
  const rows = before.type !== 'check' ? draft.rows : draft.rows.map(row => typeof row.cells[key] === 'boolean' ? { ...row, cells: { ...row.cells, [key]: row.cells[key] ? '是' : '否' } } : row)
  return { ...draft, columns: draft.columns.map(item => item.key === key ? after : item), rows }
}

/** What the preview can draw from an unfinished table. */
export function preview(draft: ChartDraft): Chart {
  const rows = draft.rows.filter(row => !isBlank(row)).slice(0, limits.points), used = new Set<string>()
  return {
    type: 'chart', id: draft.id, form: draft.form === 'bar' ? 'bar' : 'line', unit: draft.unit, note: draft.note, title: draft.title.trim() || undefined,
    x: rows.map((row, index) => String(row.cells.x ?? '').trim() || '第 ' + (index + 1) + ' 行'),
    series: draft.series.slice(0, limits.series).map((item, index) => {
      let name = item.name.trim() || '系列 ' + (index + 1)
      while (used.has(name)) name += ' '
      used.add(name)
      return { name, values: rows.map(row => { const value = toNumber(row.cells[item.key] ?? null); return typeof value === 'number' && Number.isFinite(value) ? value : null }) }
    }),
  }
}
