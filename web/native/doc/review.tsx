import { Component, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Plugin } from '@tiptap/pm/state'
import { Check as Tick, CircleAlert, CircleHelp, GripVertical, Maximize2, MicVocal, Pencil, RotateCcw, Trash2, X } from 'lucide-react'
import {
  fingerprint, readReviewBlock,
  type Check, type Gallery, type Attachment, type Image, type Live, type Notes, type Option, type Picture, type ReviewBlock, type ReviewType,
} from '../../../src/review'
import type { FeedbackEntry } from '../../../src/feedback'
import { client } from '../../session'
import { ReviewContext } from '../../review'
import { reviewNodes } from '../model'
import { Tool } from '../toolbar'
import { action } from './action'
import { Dialog, DocumentContext, EmbedPreview } from './blocks'
import { FileView } from './FileView'
import { LiveView } from './LiveView'
import { findGallery, renameCopies } from './reviewIndex'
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

function Sight({ picture, height, name }: { picture: Picture; height: number; name: string }) {
  if (picture.image) return <Photo src={picture.image} alt={picture.label ?? name} />
  if (picture.html) return <EmbedPreview html={picture.html} height={height} demo />
  return <p className="ink-words">{picture.text}</p>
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

function GalleryNode(view: ReactNodeViewProps) {
  const block = useMemo(() => read<Gallery>('gallery', view.node.attrs.data), [view.node.attrs.data])
  const { canDecide, loaded, entry, decide, track } = useContext(ReviewContext)
  const [large, enlarge] = useState<Option>()
  const chosen = block && entry(block.id), id = block?.id, waiting = loaded && !chosen
  useEffect(() => id ? track(id, waiting) : undefined, [id, waiting, track])
  if (!block) return <Shell type="gallery" view={view} label="方案对比"><Broken /></Shell>
  const at = Math.max(0, block.options.findIndex(option => option.id === chosen?.value))
  // A radio group is one stop for the Tab key. The arrows move inside it and choose.
  function arrow(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    event.stopPropagation()
    const next = (index + step + block!.options.length) % block!.options.length
    event.currentTarget.closest('[role="radiogroup"]')!.querySelectorAll<HTMLElement>('[role="radio"]')[next].focus()
    void decide(block!.id, 'pick', block!.options[next].id)
  }
  return <Shell type="gallery" view={view} label={block.question}>
    <header><h4>{block.question}</h4>{chosen && <small>{signed(chosen)}</small>}</header>
    <div className="ink-options-row" role={canDecide ? 'radiogroup' : undefined} aria-label={canDecide ? block.question : undefined}>
      {block.options.map((option, index) => {
        const picked = chosen?.value === option.id
        return <section key={option.id} className="ink-option" data-picked={picked || undefined}>
          <div className="ink-option-title">
            {canDecide ? <button type="button" role="radio" aria-checked={picked} tabIndex={index === at ? 0 : -1} onKeyDown={event => arrow(event, index)}
              onClick={() => void decide(block.id, 'pick', picked ? null : option.id)}><i />{option.label}</button>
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
  const gallery = block && findGallery(view.editor.state.doc, block.design), picked = gallery && entry(gallery.id)?.value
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
        {before ? <Sight picture={before} height={height} name="选定的设计" /> : <p className="ink-missing">{gallery ? '「' + gallery.question + '」还没有选。' : '找不到对应的方案对比。'}</p>}</figure>}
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

function ImageNode(view: ReactNodeViewProps) {
  const image = useMemo(() => read<Image>('image', view.node.attrs.data), [view.node.attrs.data])
  return <Shell type="image" view={view} label={image?.alt ?? '图片'}>{image ? <figure><Photo src={image.src} alt={image.alt} width={image.width} />{image.caption && <figcaption>{image.caption}</figcaption>}</figure> : <Broken />}</Shell>
}
function NotesNode(view: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  // The words are for whoever is speaking. Readers and the big screen never show them.
  return editing ? <NotesEditor {...view} /> : <NodeViewWrapper hidden />
}
function NotesEditor(view: ReactNodeViewProps) {
  const { node, editor, getPos, updateAttributes, deleteNode } = view
  const notes = useMemo(() => read<Notes>('notes', node.attrs.data), [node.attrs.data])
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { const area = box.current; if (area) { area.style.height = '0'; area.style.height = area.scrollHeight + 'px' } }, [notes])
  // Freshly put in, so the next thing is to write it.
  useEffect(() => { if (view.selected && notes && !notes.text) box.current?.focus() }, [])
  const leave = () => editor.commands.focus(getPos()! + node.nodeSize + 1)
  return <Shell type="notes" view={view} label="演讲者备注" plain><MicVocal size={15} />{notes
    ? <textarea ref={box} rows={1} maxLength={4000} aria-label="演讲者备注" placeholder="讲到这里要说的话，只有你看得到" value={notes.text} onChange={event => updateAttributes({ data: JSON.stringify({ text: event.target.value }) })}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') leave()
          // The page's undo covers these words too. The box alone would forget what others wrote.
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) editor.commands.redo(); else editor.commands.undo() }
          if (event.key === 'Backspace' && !notes.text) { event.preventDefault(); action(editor, deleteNode); editor.commands.focus() }
        }} /> : <Broken />}</Shell>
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

const fresh = () => Math.random().toString(36).slice(2, 8)
/** A new block starts empty and the form shows hints, so no sample words can end up in the text by accident. */
export const samples: Record<Exclude<ReviewType, 'records' | 'chart' | 'image' | 'file' | 'live'>, () => object> = {
  gallery: () => ({ id: 'choice-' + fresh(), question: '', options: [{ id: 'a', label: '', text: '' }, { id: 'b', label: '', text: '' }] }),
  check: () => ({ id: 'check-' + fresh(), claim: '', by: 'person' }),
  notes: () => ({ text: '' }),
}
