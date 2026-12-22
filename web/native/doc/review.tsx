import { Component, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Plugin } from '@tiptap/pm/state'
import { GripVertical, MicVocal, Pencil, Trash2 } from 'lucide-react'
import {
  cellProblem, readReviewBlock,
  type Cell, type Chart as ChartData, type Check, type Column, type Gallery, type Attachment, type Image, type Live, type Notes, type Records, type ReviewBlock, type ReviewType,
} from '../../../src/review'
import type { FeedbackEntry } from '../../../src/feedback'
import { decidedCell, outdatedCell } from '../../../src/decisions'
import { client } from '../../session'
import { ReviewContext } from '../../review'
import { reviewNodes } from '../model'
import { Tool } from '../toolbar'
import { action } from './action'
import { DocumentContext } from './blocks'
import { StoredCompare } from './decide/Compare'
import { nodeOf } from './decide/convert'
import { place } from './decide/edit'
import { StoredCheck } from './decide/Verify'
import { FileView } from './FileView'
import { LiveView } from './LiveView'
import { Chart } from './Chart'
import { matching, renameCopies, show, tableText } from './reviewIndex'
import { DataDialog } from './forms'

const cache = new Map<string, Promise<string>>()
/** Pictures need the same permission as the work, so they are fetched rather than linked. */
function usePicture(src?: string) {
  const { room, publishedId } = useContext(DocumentContext)
  const [state, show] = useState<{ url?: string; failed?: boolean }>({})
  const inside = src?.startsWith('asset:')
  useEffect(() => {
    if (!src || !inside) return
    let current = true
    const target = publishedId ? { id: publishedId, key: '' } : room
    if (!target) { show({ failed: true }); return }
    const key = [publishedId ? 'p' : 'room', target.id, src].join('/')
    const load = cache.get(key) ?? client.image(target, src, !!publishedId).then(blob => URL.createObjectURL(blob))
    cache.set(key, load)
    load.then(url => { if (current) show({ url }) }, () => { cache.delete(key); if (current) show({ failed: true }) })
    return () => { current = false }
  }, [src, inside, room, publishedId])
  return inside ? state : { url: src }
}

export function Photo({ src, alt, width }: { src: string; alt: string; width?: number }) {
  const { url, failed } = usePicture(src)
  return failed ? <p role="status" className="ink-missing">图片读取失败：{alt}</p>
    : url ? <img src={url} alt={alt} draggable={false} style={width ? { width } : undefined} /> : <p role="status" className="ink-missing">正在读取图片…</p>
}

function read<T extends ReviewBlock>(type: ReviewType, data: unknown): T | undefined {
  try { return readReviewBlock({ type, ...JSON.parse(String(data)) }) as T } catch { return }
}

const signed = (entry: FeedbackEntry) => entry.author + (entry.round === undefined ? ' · 还没提交' : '')

export { DataDialog }

export const titles: Record<ReviewType, string> = { gallery: '方案对比', check: '验收项', records: '数据表', chart: '图表', image: '图片', notes: '演讲者备注', file: '文件', live: '实时数据' }

function Shell({ type, view, label, children }: { type: ReviewType; view: ReactNodeViewProps; label: string; children: ReactNode }) {
  const { editing } = useContext(DocumentContext)
  // What the block held when its form opened. Someone else may change it meanwhile.
  const [base, open] = useState<string>()
  const { node, editor, updateAttributes, deleteNode } = view
  return <NodeViewWrapper contentEditable={false} className={'ink-review ink-' + type} role="group" aria-label={label}
    onKeyDown={(event: React.KeyboardEvent) => { if ((event.target as HTMLElement).matches('input,select,textarea')) event.stopPropagation() }}>
    {editing && <div className="ink-embed-actions">
      <span data-drag-handle="" title={'拖动' + titles[type]}><GripVertical size={15} />{titles[type]}</span>
      {/* Live data edits itself: its settings sit beside its numbers. */}
      {type !== 'live' && <Tool icon={Pencil} label={'编辑' + titles[type]} onClick={() => open(node.attrs.data)} />}
      <Tool icon={Trash2} label={'删除' + titles[type]} onClick={() => action(editor, deleteNode)} />
    </div>}
    {children}
    {base !== undefined && <DataDialog type={type} initial={JSON.parse(base)} changed={node.attrs.data !== base} reload={() => open(node.attrs.data)} close={() => open(undefined)} apply={data => action(editor, () => updateAttributes({ data }))} />}
  </NodeViewWrapper>
}
const Broken = () => <p role="alert" className="ink-missing">这一块的内容无法读取。</p>

/** Turns a block stored as one value into one that is written on the page. */
function convert({ editor, node, getPos }: ReactNodeViewProps) {
  const made = nodeOf(editor.schema, { type: node.type.name, ...JSON.parse(node.attrs.data) }), pos = getPos()!
  action(editor, () => editor.view.dispatch(place(editor.state.tr.replaceWith(pos, pos + node.nodeSize, made), pos + made.nodeSize - 1, -1)))
  editor.view.focus()
}
function GalleryNode(view: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const block = useMemo(() => read<Gallery>('gallery', view.node.attrs.data), [view.node.attrs.data])
  return <NodeViewWrapper contentEditable={false} className="ink-review">{block ? <StoredCompare block={block} editing={editing} convert={() => convert(view)} /> : <Broken />}</NodeViewWrapper>
}
function CheckNode(view: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const block = useMemo(() => read<Check>('check', view.node.attrs.data), [view.node.attrs.data])
  return <NodeViewWrapper contentEditable={false} className="ink-review">
    {block ? <StoredCheck block={block} doc={view.editor.state.doc} editing={editing} convert={() => convert(view)} /> : <Broken />}</NodeViewWrapper>
}

const totalNames = { sum: '合计', average: '平均', min: '最低', max: '最高', count: '条数' }
function total(column: Column, values: (Cell | undefined)[]) {
  const filled = values.filter(value => value !== undefined && value !== null && value !== '')
  if (column.total === 'count') return filled.length
  const numbers = filled as number[]
  if (!numbers.length) return
  const sum = numbers.reduce((a, b) => a + b, 0)
  return Number((column.total === 'sum' ? sum : column.total === 'average' ? sum / numbers.length : column.total === 'min' ? Math.min(...numbers) : Math.max(...numbers)).toPrecision(12))
}

function CellEditor({ column, value, label, save, cancel }: { column: Column; value: Cell | undefined; label: string; save: (value: Cell) => void; cancel: () => void }) {
  const [text, write] = useState(value === undefined || value === null ? '' : String(value))
  const [problem, warn] = useState('')
  const done = useRef(false)
  function finish(next: string) {
    if (done.current) return
    const result = next.trim() === '' ? null : column.type === 'number' ? Number(next) : next.trim()
    const problem = cellProblem(column, result)
    if (problem) { warn(problem); return }
    done.current = true
    save(result)
  }
  if (column.type === 'select') return <select autoFocus aria-label={label} value={text} onBlur={cancel} onChange={event => { write(event.target.value); finish(event.target.value) }}>
    <option value="">（空）</option>{column.options!.map(option => <option key={option}>{option}</option>)}</select>
  return <><input autoFocus aria-label={label} aria-invalid={!!problem || undefined} title={problem || undefined} type={column.type === 'date' ? 'date' : 'text'} inputMode={column.type === 'number' ? 'decimal' : undefined}
    maxLength={500} value={text} onChange={event => { write(event.target.value); warn('') }} onBlur={() => problem ? cancel() : finish(text)}
    onKeyDown={event => {
      if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); finish(text) }
      if (event.key === 'Escape') { done.current = true; cancel() }
    }} />{problem && <small role="alert">{problem}</small>}</>
}

type Row = Records['rows'][number]
/** A stored decision this column can show. Anything else is left out rather than drawn. */
function decisionFor(entry: FeedbackEntry | undefined, column: Column) {
  if (!entry || entry.kind !== 'cell' || !column.editable) return
  const { value } = entry
  return value === null || typeof value === 'object' || !cellProblem(column, value) ? entry : undefined
}

function RecordsNode(view: ReactNodeViewProps) {
  const block = useMemo(() => read<Records>('records', view.node.attrs.data), [view.node.attrs.data])
  const { canDecide, entry, decide } = useContext(ReviewContext)
  const [editing, edit] = useState('')
  const [order, sort] = useState<{ column: string; down: boolean }>()
  const [query, search] = useState('')
  const decision = (row: string, column: Column) => decisionFor(entry(block!.id + '/' + row + '/' + column.id), column)
  const cell = (row: Row, column: Column): Cell | undefined => {
    const changed = decision(row.id, column)
    return changed && changed.value !== null && !outdatedCell(changed, row[column.id] ?? null) ? decidedCell(changed.value) : row[column.id]
  }
  const sorted = useMemo(() => {
    if (!block) return []
    const sorting = order && block.columns.find(column => column.id === order.column)
    if (!sorting) return block.rows
    return [...block.rows].sort((a, b) => {
      const [x, y] = [cell(a, sorting), cell(b, sorting)], empty = (value: unknown) => value === undefined || value === null
      if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y))
      const by = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'zh-CN', { numeric: true })
      return order!.down ? -by : by
    })
  }, [block, entry, order])
  const text = useMemo(() => block && tableText(block.columns, block.rows, cell), [block, entry])
  const outdated = useMemo(() => block ? block.rows.flatMap(row => block.columns.flatMap(column => {
    const changed = decision(row.id, column)
    return changed && outdatedCell(changed, row[column.id] ?? null) ? [{ row, column, changed }] : []
  })) : [], [block, entry])
  if (!block) return <Shell type="records" view={view} label="数据表"><Broken /></Shell>
  const { columns, rows } = block
  const word = query.trim(), shown = matching(sorted, text!, query)
  const name = (row: Row) => show(columns[0], row[columns[0].id]) || row.id
  function save(row: Row, column: Column, value: Cell) {
    edit('')
    const original = row[column.id] ?? null, target = block!.id + '/' + row.id + '/' + column.id
    if (value === (cell(row, column) ?? null)) return
    // Going back to the author's value is not a change any more.
    void decide(target, 'cell', value === original ? null : value ?? { cleared: true })
  }
  return <Shell type="records" view={view} label={block.title ?? '数据表'}>
    <header>{block.title && <h4>{block.title}</h4>}{rows.length > 8 && <input type="search" aria-label="查找行" placeholder="查找" value={query} onChange={event => search(event.target.value)} />}
      <small>{word ? shown.length + ' / ' : ''}{rows.length} 行</small></header>
    <div className="ink-scroll" tabIndex={0} role="region" aria-label={(block.title ?? '数据表') + '内容'}><table>
      <thead><tr>{columns.map(column => <th key={column.id} data-number={column.type === 'number' || undefined} aria-sort={order?.column === column.id ? order.down ? 'descending' : 'ascending' : undefined}>
        <button type="button" onClick={() => sort(order?.column !== column.id ? { column: column.id, down: false } : order.down ? undefined : { column: column.id, down: true })}>
          {column.label}{order?.column === column.id && (order.down ? ' ↓' : ' ↑')}</button></th>)}</tr></thead>
      <tbody>{shown.map(row => <tr key={row.id}>{columns.map(column => {
        const key = row.id + '/' + column.id, value = cell(row, column), stored = decision(row.id, column), label = column.label + '，' + name(row)
        const open = canDecide && column.editable
        const changed = stored && stored.value !== null && !outdatedCell(stored, row[column.id] ?? null) ? stored : undefined
        return <td key={column.id} data-number={column.type === 'number' || undefined} data-changed={!!changed || undefined} title={changed ? signed(changed) + '，原来是 ' + (show(column, row[column.id]) || '空') : undefined}>
          {open && column.type === 'check' ? <input type="checkbox" aria-label={label} checked={value === true} onChange={event => save(row, column, event.target.checked)} />
            : open && editing === key ? <CellEditor column={column} value={value} label={label} save={next => save(row, column, next)} cancel={() => edit('')} />
            : open ? <button type="button" aria-label={label + '，' + (show(column, value) || '空') + '，点击修改'} onClick={() => edit(key)}>{show(column, value) || <span>填写</span>}</button>
            : column.type === 'link' && value ? <a href={String(value)} target="_blank" rel="noopener noreferrer nofollow">{String(value).replace(/^https?:\/\//, '')}</a>
            : show(column, value)}
        </td>
      })}</tr>)}</tbody>
      {columns.some(column => column.total) && <tfoot><tr>{columns.map(column => <td key={column.id} data-number={column.type === 'number' || undefined}>
        {column.total && <><small>{totalNames[column.total]}</small> {show({ ...column, type: 'number' }, total(column, shown.map(row => cell(row, column))))}</>}</td>)}</tr></tfoot>}
    </table></div>
    {!shown.length && <p role="status" className="ink-missing">{rows.length ? '没有符合的行。' : '还没有数据。'}</p>}
    {outdated.length > 0 && <ul className="ink-outdated" role="status">{outdated.map(({ row, column, changed }) => <li key={row.id + '/' + column.id}>
      {name(row)} 的{column.label}：作者后来写成了「{show(column, row[column.id]) || '空'}」，{changed.mine ? '你' : changed.author}之前改的「{show(column, decidedCell(changed.value)) || '空'}」不再生效。
      {canDecide && <button type="button" onClick={() => void decide(block.id + '/' + row.id + '/' + column.id, 'cell', null)}>知道了</button>}
    </li>)}</ul>}
  </Shell>
}

function ChartNode(view: ReactNodeViewProps) {
  const chart = useMemo(() => read<ChartData>('chart', view.node.attrs.data), [view.node.attrs.data])
  return <Shell type="chart" view={view} label={chart?.title ?? '图表'}>{chart ? <Chart chart={chart} /> : <Broken />}</Shell>
}
function ImageNode(view: ReactNodeViewProps) {
  const image = useMemo(() => read<Image>('image', view.node.attrs.data), [view.node.attrs.data])
  return <Shell type="image" view={view} label={image?.alt ?? '图片'}>{image ? <figure><Photo src={image.src} alt={image.alt} width={image.width} />{image.caption && <figcaption>{image.caption}</figcaption>}</figure> : <Broken />}</Shell>
}
function NotesNode(view: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const notes = useMemo(() => read<Notes>('notes', view.node.attrs.data), [view.node.attrs.data])
  return <NodeViewWrapper contentEditable={false} className="ink-speaker" hidden={!editing || undefined} aria-label="演讲者备注">
    <span title="只有能编辑的人看得到"><MicVocal size={15} /></span>
    <button type="button" className="ink-speaker-text" onClick={() => convert(view)}>{notes?.text || '讲到这里要说的话'}</button>
  </NodeViewWrapper>
}
function FileNode(view: ReactNodeViewProps) {
  const file = useMemo(() => read<Attachment>('file', view.node.attrs.data), [view.node.attrs.data])
  return <Shell type="file" view={view} label={file?.name ?? '文件'}>{file ? <FileView file={file} /> : <Broken />}</Shell>
}
function LiveNode(view: ReactNodeViewProps) {
  const live = useMemo(() => read<Live>('live', view.node.attrs.data), [view.node.attrs.data])
  return <Shell type="live" view={view} label={live?.title ?? '实时数据'}>{live ? <LiveView live={live} /> : <Broken />}</Shell>
}

const views: Record<ReviewType, (view: ReactNodeViewProps) => ReactNode> = { gallery: GalleryNode, check: CheckNode, records: RecordsNode, chart: ChartNode, image: ImageNode, notes: NotesNode, file: FileNode, live: LiveNode }
/** One block that cannot be drawn must not take the page with it. It tries again when its data or the decisions change. */
class Guard extends Component<{ reset: unknown; fallback: ReactNode; children: ReactNode }, { failed: boolean; reset: unknown }> {
  state = { failed: false, reset: this.props.reset }
  static getDerivedStateFromError() { return { failed: true } }
  static getDerivedStateFromProps(props: { reset: unknown }, state: { reset: unknown }) {
    return props.reset === state.reset ? null : { failed: false, reset: props.reset }
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}
function guarded(type: ReviewType) {
  const View = views[type]
  return function Guarded(view: ReactNodeViewProps) {
    const review = useContext(ReviewContext)
    const reset = useMemo(() => ({}), [view.node.attrs.data, review])
    return <Guard reset={reset} fallback={<Shell type={type} view={view} label={titles[type]}><Broken /></Shell>}><View {...view} /></Guard>
  }
}
export const richReviewNodes = reviewNodes.map((node, index) => node.extend({
  addNodeView: () => ReactNodeViewRenderer(guarded(node.name as ReviewType)),
  // One plugin serves every kind of block.
  addProseMirrorPlugins: () => index ? [] : [new Plugin({ appendTransaction: (transactions, before, after) => renameCopies(transactions, before, after) })],
}))

const fresh = () => Math.random().toString(36).slice(2, 8)
/** A new block starts empty and the form shows hints, so no sample words can end up in the text by accident. */
export const samples: Record<'records' | 'chart', () => object> = {
  records: () => ({ id: 'table-' + fresh(), columns: [{ id: 'col-1', label: '', type: 'text' }, { id: 'col-2', label: '', type: 'text' }],
    rows: [{ id: 'r' + fresh() }, { id: 'r' + fresh() }, { id: 'r' + fresh() }] }),
  chart: () => ({ id: 'chart-' + fresh(), form: 'line', x: ['', '', ''], series: [{ name: '', values: [null, null, null] }] }),
}
