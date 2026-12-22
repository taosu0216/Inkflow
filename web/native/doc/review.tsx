import { Component, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Plugin } from '@tiptap/pm/state'
import { GripVertical, MicVocal, Pencil, Trash2 } from 'lucide-react'
import {
  readReviewBlock,
  type Check, type Gallery, type Attachment, type Image, type Live, type Notes, type ReviewBlock, type ReviewType,
} from '../../../src/review'
import type { FeedbackEntry } from '../../../src/feedback'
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
import { renameCopies } from './reviewIndex'
import { DataDialog } from './forms'
import { RecordsNode } from './data/Records'
import { ChartNode } from './data/ChartBlock'
import { mergeFields } from './data/merge'
import './data/data.css'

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

export function read<T extends ReviewBlock>(type: ReviewType, data: unknown): T | undefined {
  try { return readReviewBlock({ type, ...JSON.parse(String(data)) }) as T } catch { return }
}

export const signed = (entry: FeedbackEntry) => entry.author + (entry.round === undefined ? ' · 还没提交' : '')

export { DataDialog }

export const titles: Record<ReviewType, string> = { gallery: '方案对比', check: '验收项', records: '数据表', chart: '图表', image: '图片', notes: '演讲者备注', file: '文件', live: '连接器数据' }

export function Shell({ type, view, label, plain, actions, children }: { type: ReviewType; view: ReactNodeViewProps; label: string; children: ReactNode
  /** Edited where it stands, so there is no form to open. */
  plain?: boolean; actions?: ReactNode }) {
  const { editing } = useContext(DocumentContext)
  // What the block held when its form opened. Someone else may change it meanwhile.
  const [base, open] = useState<string>()
  const { node, editor, updateAttributes, deleteNode } = view
  return <NodeViewWrapper contentEditable={false} className={'ink-review ink-' + type} role="group" aria-label={label}
    onKeyDown={(event: React.KeyboardEvent) => { if ((event.target as HTMLElement).matches('input,select,textarea')) event.stopPropagation() }}>
    {/* Where the pointer asks for the block's own tab. */}
    {editing && <span className="ink-edge" />}
    {editing && <div className="ink-embed-actions">
      <span data-drag-handle="" title={'拖动' + titles[type]}><GripVertical size={15} />{titles[type]}</span>
      {/* Live data edits itself: its settings sit beside its numbers. */}
      {type !== 'live' && !plain && <Tool icon={Pencil} label={'编辑' + titles[type]} onClick={() => open(node.attrs.data)} />}
      {actions}
      <Tool icon={Trash2} label={'删除' + titles[type]} onClick={() => action(editor, deleteNode)} />
    </div>}
    {children}
    {base !== undefined && <DataDialog type={type} initial={JSON.parse(base)} changed={node.attrs.data !== base} reload={() => open(node.attrs.data)} close={() => open(undefined)} apply={data => action(editor, () => updateAttributes({ data }))} />}
  </NodeViewWrapper>
}
export const Broken = () => <p role="alert" className="ink-missing">这一块的内容无法读取。</p>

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
  return <Shell type="live" view={view} label={live?.title ?? '连接器数据'}>{live ? <LiveView live={live} /> : <Broken />}</Shell>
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
  // One of each plugin serves every kind of block.
  addProseMirrorPlugins: () => index ? [] : [mergeFields(), new Plugin({ appendTransaction: (transactions, before, after) => renameCopies(transactions, before, after) })],
}))
