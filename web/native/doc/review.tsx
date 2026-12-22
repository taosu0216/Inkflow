import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import { Check as Tick, CircleAlert, CircleHelp, GripVertical, Maximize2, MicVocal, Pencil, RotateCcw, Trash2, X } from 'lucide-react'
import {
  cellProblem, fingerprint, isReviewType, readReviewBlock,
  type Cell, type Chart as ChartData, type Check, type Column, type Gallery, type Attachment, type Image, type Live, type Notes, type Option, type Picture, type Records, type ReviewBlock, type ReviewType,
} from '../../../src/review'
import type { FeedbackEntry } from '../../../src/feedback'
import { recordsFromCsv } from '../../../src/csv'
import { client } from '../../session'
import { ReviewContext } from '../../review'
import { reviewNodes } from '../model'
import { Tool } from '../toolbar'
import { action } from './action'
import { Dialog, DocumentContext, EmbedPreview } from './blocks'
import { FileView } from './FileView'
import { LiveView } from './LiveView'
import { Chart } from './Chart'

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

function Sight({ picture, height, name }: { picture: Picture; height: number; name: string }) {
  if (picture.image) return <Photo src={picture.image} alt={picture.label ?? name} />
  if (picture.html) return <EmbedPreview html={picture.html} height={height} demo />
  return <p className="ink-words">{picture.text}</p>
}

function read<T extends ReviewBlock>(type: ReviewType, data: unknown): T | undefined {
  try { return readReviewBlock({ type, ...JSON.parse(String(data)) }) as T } catch { return }
}

/** The approved design may be a choice made earlier in the same document. */
function findGallery(editor: Editor, id?: string) {
  let found: Gallery | undefined
  if (id) editor.state.doc.descendants(node => {
    if (node.type.name === 'gallery' && !found) {
      const block = read<Gallery>('gallery', node.attrs.data)
      if (block?.id === id) found = block
    }
    return !found
  })
  return found
}

const signed = (entry: FeedbackEntry) => entry.author + (entry.round === undefined ? ' · 还没提交' : '')

export function DataDialog({ type, initial, apply, close }: { type: ReviewType; initial: object; apply: (data: string) => void; close: () => void }) {
  const [text, write] = useState(() => JSON.stringify(initial, null, 2))
  const [error, report] = useState('')
  return <Dialog label={'编辑' + titles[type]} close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      try {
        const { type: _, ...data } = readReviewBlock({ type, ...JSON.parse(text) })
        apply(JSON.stringify(data))
        close()
      } catch (error) { report(error instanceof SyntaxError ? '内容格式有误，请检查引号、逗号和括号。' : (error as Error).message) }
    }}>
      {type === 'records' && <label className="ink-file">从 CSV 导入，替换现有的行
        <input type="file" accept=".csv,text/csv" onChange={event => {
          const file = event.target.files?.[0]
          if (file) void file.text().then(source => {
            const now = JSON.parse(text)
            write(JSON.stringify({ ...now, ...recordsFromCsv(source, now.columns, now.rows) }, null, 2))
            report('')
          }).catch(error => report(error instanceof SyntaxError ? '请先改好下面的内容，再导入。' : (error as Error).message))
        }} /></label>}
      <label>内容
        <textarea aria-label="内容" className="ink-data" spellCheck={false} required autoFocus value={text} onChange={event => write(event.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" onClick={close}>取消</button><button type="submit">应用</button></footer>
    </form>
  </Dialog>
}

export const titles: Record<ReviewType, string> = { gallery: '方案组', check: '验收项', records: '数据表', chart: '图表', image: '图片', notes: '演讲者备注', file: '文件', live: '实时数据' }

function Shell({ type, view, label, children }: { type: ReviewType; view: ReactNodeViewProps; label: string; children: ReactNode }) {
  const { editing } = useContext(DocumentContext)
  const [open, setOpen] = useState(false)
  const { node, editor, updateAttributes, deleteNode } = view
  return <NodeViewWrapper contentEditable={false} className={'ink-review ink-' + type} role="group" aria-label={label}
    onKeyDown={(event: React.KeyboardEvent) => { if ((event.target as HTMLElement).matches('input,select,textarea')) event.stopPropagation() }}>
    {editing && <div className="ink-embed-actions">
      <span data-drag-handle="" title={'拖动' + titles[type]}><GripVertical size={15} />{titles[type]}</span>
      <Tool icon={Pencil} label={'编辑' + titles[type]} onClick={() => setOpen(true)} />
      <Tool icon={Trash2} label={'删除' + titles[type]} onClick={() => action(editor, deleteNode)} />
    </div>}
    {children}
    {open && <DataDialog type={type} initial={JSON.parse(node.attrs.data)} close={() => setOpen(false)} apply={data => action(editor, () => updateAttributes({ data }))} />}
  </NodeViewWrapper>
}
const Broken = () => <p role="alert" className="ink-missing">这一块的内容无法读取。</p>

function GalleryNode(view: ReactNodeViewProps) {
  const block = useMemo(() => read<Gallery>('gallery', view.node.attrs.data), [view.node.attrs.data])
  const { canDecide, loaded, entry, decide, track } = useContext(ReviewContext)
  const [large, enlarge] = useState<Option>()
  const chosen = block && entry(block.id), id = block?.id, waiting = loaded && !chosen
  useEffect(() => id ? track(id, waiting) : undefined, [id, waiting, track])
  if (!block) return <Shell type="gallery" view={view} label="方案组"><Broken /></Shell>
  return <Shell type="gallery" view={view} label={block.question}>
    <header><h4>{block.question}</h4>{chosen && <small>{signed(chosen)}</small>}</header>
    <div className="ink-options-row" role={canDecide ? 'radiogroup' : undefined} aria-label={canDecide ? block.question : undefined}>
      {block.options.map(option => {
        const picked = chosen?.value === option.id
        return <section key={option.id} className="ink-option" data-picked={picked || undefined}>
          <div className="ink-option-title">
            {canDecide ? <button type="button" role="radio" aria-checked={picked} onClick={() => void decide(block.id, 'pick', picked ? null : option.id)}><i />{option.label}</button>
              : <b>{picked && <Tick size={15} />}{option.label}</b>}
            {block.recommend === option.id && <em>推荐</em>}
            <button type="button" className="ink-large" aria-label={'放大 ' + option.label} title="放大" onClick={() => enlarge(option)}><Maximize2 size={14} /></button>
          </div>
          <Sight picture={option} height={block.height ?? 260} name={option.label} />
          {option.note && <p>{option.note}</p>}
        </section>
      })}
    </div>
    {large && <Dialog label={large.label} close={() => enlarge(undefined)}><div className="ink-zoom"><Sight picture={large} height={Math.round(innerHeight * .68)} name={large.label} />
      <footer><button type="button" onClick={() => enlarge(undefined)}>关闭</button></footer></div></Dialog>}
  </Shell>
}

const results: Record<string, string> = { pass: '已通过', reject: '已驳回', waive: '已接受不验证' }
function CheckNode(view: ReactNodeViewProps) {
  const block = useMemo(() => read<Check>('check', view.node.attrs.data), [view.node.attrs.data])
  const { canDecide, loaded, entry, decide, track } = useContext(ReviewContext)
  const [rejecting, reject] = useState(false)
  const [reason, write] = useState('')
  const verdict = block && entry(block.id), value = verdict?.value as { result: string; seen: string } | undefined
  const gallery = block && findGallery(view.editor, block.design), picked = gallery && entry(gallery.id)?.value
  const stale = !!block && !!value && value.seen !== fingerprint(block, picked)
  const result = value && !stale ? value.result : undefined
  // A rejected claim stays with the person until new evidence arrives and passes.
  const waiting = loaded && !result && (block?.by === 'person' || block?.by === 'gap' || stale), id = block?.id
  useEffect(() => id ? track(id, waiting) : undefined, [id, waiting, track])
  if (!block) return <Shell type="check" view={view} label="验收项"><Broken /></Shell>
  const design = gallery?.options.find(option => option.id === picked)
  const before = block.before ?? design, height = block.height ?? 300
  const judge = (result: string, note?: string) => {
    void decide(block.id, 'verdict', { result, seen: fingerprint(block, picked) }, note)
    reject(false)
    write('')
  }
  const status = result ? results[result] : stale ? '内容更新了，请重新看' : block.by === 'agent' ? '助手已验证' : block.by === 'gap' ? '没有验证' : '等你判断'
  const Icon = result === 'reject' ? X : result || block.by === 'agent' && !stale ? Tick : block.by === 'gap' ? CircleAlert : CircleHelp
  const body = <>
    {block.reason && <p className="ink-reason">{block.reason}</p>}
    {(before || block.after || block.design) && <div className="ink-compare">
      {(before || block.design) && <figure><figcaption>{before?.label ? '选定的设计 · ' + before.label : '选定的设计'}</figcaption>
        {before ? <Sight picture={before} height={height} name="选定的设计" /> : <p className="ink-missing">{gallery ? '「' + gallery.question + '」还没有选。' : '找不到对应的方案组。'}</p>}</figure>}
      {block.after && <figure><figcaption>{block.after.label ?? '实际结果'}</figcaption><Sight picture={block.after} height={height} name="实际结果" /></figure>}
    </div>}
    {block.evidence && <details className="ink-evidence" open={!block.after || undefined}><summary>原始输出</summary><pre>{block.evidence}</pre></details>}
  </>
  return <Shell type="check" view={view} label={block.claim}>
    <header data-result={result ?? (stale ? 'stale' : block.by)}>
      <i><Icon size={15} strokeWidth={2.2} /></i><h4>{block.claim}</h4><small>{status}{verdict && !stale && ' · ' + signed(verdict)}</small>
    </header>
    {verdict?.note && <blockquote>{verdict.note}</blockquote>}
    {/* What a command proved stays folded. What needs eyes is open. */}
    {block.by === 'agent' && !stale && result !== 'reject' ? <details className="ink-folded"><summary>查看证据</summary>{body}</details> : body}
    {canDecide && <footer>
      {rejecting ? <form onSubmit={event => { event.preventDefault(); judge('reject', reason.trim() || undefined) }}>
        <input autoFocus aria-label="哪里不对" placeholder="哪里不对？可以不填" maxLength={1000} value={reason} onChange={event => write(event.target.value)} />
        <button type="submit">驳回</button><button type="button" onClick={() => reject(false)}>取消</button>
      </form> : result ? <button type="button" onClick={() => void decide(block.id, 'verdict', null)}><RotateCcw size={13} />改主意</button> : <>
        {block.by === 'gap' ? <button type="button" className="is-main" onClick={() => judge('waive')}>接受不验证</button>
          : (block.by === 'person' || stale) && <button type="button" className="is-main" onClick={() => judge('pass')}><Tick size={14} />通过</button>}
        <button type="button" onClick={() => reject(true)}><X size={14} />{block.by === 'gap' ? '需要验证' : '驳回'}</button>
      </>}
    </footer>}
  </Shell>
}

const show = (column: Column, value: Cell | undefined) => value === undefined || value === null ? '' : column.type === 'check' ? value ? '是' : '否'
  : column.type === 'number' ? Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 4 }) : String(value)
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

function RecordsNode(view: ReactNodeViewProps) {
  const block = useMemo(() => read<Records>('records', view.node.attrs.data), [view.node.attrs.data])
  const { canDecide, entry, decide } = useContext(ReviewContext)
  const [editing, edit] = useState('')
  const [order, sort] = useState<{ column: string; down: boolean }>()
  const [query, search] = useState('')
  if (!block) return <Shell type="records" view={view} label="数据表"><Broken /></Shell>
  const { columns, rows } = block
  const decision = (row: string, column: string) => entry(block.id + '/' + row + '/' + column)
  const cell = (row: Records['rows'][number], column: Column): Cell | undefined => {
    const changed = decision(row.id, column.id)
    return changed ? changed.value && typeof changed.value === 'object' ? null : changed.value as Cell : row[column.id]
  }
  const word = query.trim().toLowerCase()
  const shown = rows.filter(row => !word || columns.some(column => show(column, cell(row, column)).toLowerCase().includes(word)))
  const sorting = order && columns.find(column => column.id === order.column)
  if (sorting) shown.sort((a, b) => {
    const [x, y] = [cell(a, sorting), cell(b, sorting)], empty = (value: unknown) => value === undefined || value === null
    if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y))
    const by = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'zh-CN', { numeric: true })
    return order!.down ? -by : by
  })
  function save(row: Records['rows'][number], column: Column, value: Cell) {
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
        const key = row.id + '/' + column.id, value = cell(row, column), changed = decision(row.id, column.id), label = column.label + '，' + (show(columns[0], row[columns[0].id]) || row.id)
        const open = canDecide && column.editable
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
  // The words are for whoever is speaking. Readers and the big screen never show them.
  return editing ? <Shell type="notes" view={view} label="演讲者备注"><MicVocal size={15} /><p>{notes?.text}</p></Shell> : <NodeViewWrapper hidden />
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
export const richReviewNodes = reviewNodes.map(node => isReviewType(node.name) ? node.extend({ addNodeView: () => ReactNodeViewRenderer(views[node.name as ReviewType]) }) : node)

const fresh = () => Math.random().toString(36).slice(2, 8)
export const samples: Record<Exclude<ReviewType, 'image' | 'file' | 'live'>, () => object> = {
  gallery: () => ({ id: 'choice-' + fresh(), question: '选哪个方案？', recommend: 'a', options: [
    { id: 'a', label: '方案一', text: '写下这个方案的做法。', note: '好处和代价' }, { id: 'b', label: '方案二', text: '写下这个方案的做法。' }] }),
  check: () => ({ id: 'check-' + fresh(), claim: '写下要确认的结果', by: 'person', after: { text: '写下实际结果，或换成图片。' } }),
  records: () => ({ id: 'table-' + fresh(), title: '待办清单', columns: [{ id: 'title', label: '事项', type: 'text' },
    { id: 'state', label: '决定', type: 'select', options: ['做', '以后再说', '不做'], editable: true }, { id: 'days', label: '天数', type: 'number', editable: true, total: 'sum' }],
    rows: [{ id: 'one', title: '第一件事', state: '做', days: 2 }, { id: 'two', title: '第二件事', days: 1 }] }),
  chart: () => ({ id: 'chart-' + fresh(), title: '每周访问', form: 'line', unit: '次', x: ['第 1 周', '第 2 周', '第 3 周', '第 4 周'], series: [{ name: '访问', values: [120, 180, 160, 240] }] }),
  notes: () => ({ text: '写下讲到这里要说的话。' }),
}
