import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Accessibility, AudioLines, Captions, ChevronsDownUp, GripVertical, ImageUp, Trash2 } from 'lucide-react'
import { stored } from '../../../../src/native'
import { readReviewBlock, type Attachment, type Image } from '../../../../src/review'
import { Tool } from '../../toolbar'
import { action } from '../action'
import { DocumentContext } from '../blocks'
import { FileView } from '../FileView'
import { useDraft } from '../merge'
import { Photo } from '../Photo'
import { useLiveText, writeWords } from '../words'
import { kindOf } from './kinds'
import { TranscriptDialog } from './Transcript'
import { pictureName, send } from './upload'

function Block({ view, type, name, label, tools, children }: { view: ReactNodeViewProps; type: 'image' | 'file'; name: string; label: string; tools?: ReactNode; children: ReactNode }) {
  const { editing } = useContext(DocumentContext)
  return <NodeViewWrapper contentEditable={false} className={'ink-review ink-' + type} role="group" aria-label={label}
    onKeyDown={(event: React.KeyboardEvent) => { if ((event.target as HTMLElement).matches('input')) event.stopPropagation() }}>
    {editing && <div className="ink-embed-actions">
      <span data-drag-handle="" title={'拖动' + name}><GripVertical size={15} />{name}</span>
      {tools}
      <Tool icon={Trash2} label={'删除' + name} onClick={() => action(view.editor, view.deleteNode)} />
    </div>}
    {children}
  </NodeViewWrapper>
}

/** What the block holds, and a way to change one setting of it at a time. */
function useStored<T>(view: ReactNodeViewProps, type: 'image' | 'file') {
  const words = view.node.childCount ? view.node.textContent : undefined
  const value = useMemo(() => { try { return readReviewBlock({ type, ...stored(type, view.node.attrs, words) }) as T } catch { return undefined } }, [view.node.attrs, words, type])
  const write = (attrs: Record<string, unknown>) => action(view.editor, () => view.updateAttributes(attrs))
  return [value, write] as const
}
/** The picture or file itself, which changes as a whole. */
function source(view: ReactNodeViewProps, src: string) {
  return JSON.stringify({ ...JSON.parse(String(view.node.attrs.data)), src })
}

/** Enter and Esc finish a line of words under a block and hand the keyboard back to the text below. */
function finish(view: ReactNodeViewProps) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    view.editor.commands.focus(view.getPos()! + view.node.nodeSize + 1)
  }
}

/** The words under a block. They are text of their own, so two people can write them at once. */
function Caption({ view, label, value, hint, focus, enter, leave }: {
  view: ReactNodeViewProps; label: string; value: string; hint: string; focus?: boolean
  /** Keeps the field while it is in use, even with every word taken out of it. */
  enter: () => void; leave: () => void
}) {
  const [draft, change, field] = useLiveText<HTMLInputElement>(value, next => writeWords(view.editor, view.getPos(), next))
  useEffect(() => { if (focus) field.current?.focus() }, [focus])
  return <input ref={field} className="ink-words-field" aria-label={label} placeholder={hint} maxLength={300} value={draft}
    onChange={event => change(event.target.value)} onKeyDown={finish(view)} onFocus={enter} onBlur={leave} />
}
/** A short label that is written on leaving, joined with what someone else wrote meanwhile. */
function Label({ view, label, value, hint, save, leave }: { view: ReactNodeViewProps; label: string; value: string; hint: string; save: (text: string) => void; leave: () => void }) {
  const [draft, change, commit] = useDraft(value, save)
  return <input autoFocus className="ink-words-field" aria-label={label} placeholder={hint} maxLength={300} value={draft}
    onChange={event => change(event.target.value)} onKeyDown={finish(view)} onBlur={() => { commit(); leave() }} />
}

export function ImageNode(view: ReactNodeViewProps) {
  const { editing, room } = useContext(DocumentContext)
  const [image, write] = useStored<Image>(view, 'image')
  const [asked, ask] = useState<'caption' | 'alt'>()
  const [dragged, drag] = useState<number>()
  const [sending, progress] = useState<string>()
  const figure = useRef<HTMLElement>(null), picker = useRef<HTMLInputElement>(null), from = useRef({ x: 0, width: 0 })
  if (!image) return <Block view={view} type="image" name="图片" label="图片"><p role="alert" className="ink-missing">这一块的内容无法读取。</p></Block>
  // A card of a comparison or a shot of a check keeps only the picture itself, and has its own button to change it.
  const pos = view.getPos(), card = pos !== undefined && ['compareOption', 'verifyShot'].includes(view.editor.state.doc.resolve(pos).parent.type.name)
  if (card) return <Block view={view} type="image" name="图片" label={image.alt}><figure><Photo src={image.src} alt={image.alt} /></figure></Block>

  const shown = () => figure.current!.querySelector('img')?.getBoundingClientRect().width ?? image.width ?? 0
  const fit = (width: number) => Math.round(Math.max(80, Math.min(figure.current!.clientWidth, 2400, width)))
  function resize(side: -1 | 1) {
    return (event: PointerEvent<HTMLButtonElement>) => {
      if (event.type === 'pointerdown') {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        from.current = { x: event.clientX, width: shown() }
        drag(from.current.width)
      } else if (dragged === undefined) return
      // The picture stays centred, so each edge moves half of the change.
      else if (event.type === 'pointermove') drag(fit(from.current.width + (event.clientX - from.current.x) * 2 * side))
      else { if (dragged !== from.current.width) write({ width: fit(dragged) }); drag(undefined) }
    }
  }
  async function replace(file: File) {
    progress('正在换图…')
    try {
      const src = await send(room!, file, part => progress('正在换图 ' + Math.round(part * 100) + '%'))
      if (!/\.(?:png|jpg|webp|gif)$/.test(src)) throw Error('请选一张图片。')
      write({ data: source(view, src), alt: pictureName(file.name) })
      progress(undefined)
    } catch (error) { progress((error as Error).message) }
  }
  const handle = (side: -1 | 1) => <button type="button" className="ink-resize" data-side={side < 0 ? 'left' : 'right'} role="slider" aria-label="图片宽度" title="拖动改变大小"
    aria-valuenow={dragged ?? image.width ?? 0} aria-valuemin={80} aria-valuemax={2400} onPointerDown={resize(side)} onPointerMove={resize(side)} onPointerUp={resize(side)} onPointerCancel={() => drag(undefined)}
    onKeyDown={event => {
      const step = { ArrowLeft: -40, ArrowDown: -40, ArrowRight: 40, ArrowUp: 40 }[event.key]
      if (!step) return
      event.preventDefault()
      event.stopPropagation()
      write({ width: fit(shown() + step) })
    }} />

  return <Block view={view} type="image" name="图片" label={image.alt} tools={<>
    {room && <Tool icon={ImageUp} label="换图" onClick={() => picker.current!.click()} />}
    <Tool icon={Captions} label="图注" active={asked === 'caption'} onClick={() => ask('caption')} />
    <Tool icon={Accessibility} label="替代文字" active={asked === 'alt'} onClick={() => ask(asked === 'alt' ? undefined : 'alt')} />
  </>}>
    <figure ref={figure}>
      <span className="ink-frame" data-resizing={dragged !== undefined || undefined}>
        <Photo src={image.src} alt={image.alt} width={dragged ?? image.width} />
        {editing && <>{handle(-1)}{handle(1)}</>}
      </span>
      {sending && <p role="status" className="ink-missing">{sending}</p>}
      {editing && asked === 'alt' && <Label view={view} label="替代文字" value={image.alt} hint="给看不见图的人描述这张图" save={alt => write({ alt: alt.trim() || '图片' })} leave={() => ask(undefined)} />}
      {editing && (image.caption || asked === 'caption') ? <figcaption><Caption view={view} label="图注" value={image.caption ?? ''} hint="写图注" focus={asked === 'caption'} enter={() => ask('caption')} leave={() => ask(undefined)} /></figcaption>
        : image.caption && <figcaption>{image.caption}</figcaption>}
    </figure>
    <input ref={picker} hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => {
      const [file] = event.target.files ?? []
      event.target.value = ''
      if (file) void replace(file)
    }} />
  </Block>
}

export function FileNode(view: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const [file, write] = useStored<Attachment>(view, 'file')
  const [asked, ask] = useState(false)
  const [writing, transcribe] = useState(false)
  if (!file) return <Block view={view} type="file" name="文件" label="文件"><p role="alert" className="ink-missing">这一块的内容无法读取。</p></Block>
  return <Block view={view} type="file" name="文件" label={file.name} tools={<>
    <Tool icon={Captions} label="说明" active={asked} onClick={() => ask(true)} />
    {(kindOf(file) === 'audio' || kindOf(file) === 'video') && <Tool icon={AudioLines} label="逐字稿" active={!!file.transcript} onClick={() => transcribe(true)} />}
    {kindOf(file) !== 'other' && <Tool icon={ChevronsDownUp} label="默认收起" active={!!file.folded} onClick={() => write({ folded: !file.folded })} />}
  </>}>
    <FileView file={file} rename={editing ? name => write({ name }) : undefined}
      caption={editing && (file.caption || asked) ? <p className="ink-attach-caption"><Caption view={view} label="说明" value={file.caption ?? ''} hint="写一句说明" focus={asked} enter={() => ask(true)} leave={() => ask(false)} /></p> : undefined} />
    {writing && <TranscriptDialog host={view.editor.view.dom.closest('.ink-native') ?? document.body} lines={file.transcript} close={() => transcribe(false)} save={lines => {
      const { transcript: _, ...data } = JSON.parse(String(view.node.attrs.data))
      write({ data: JSON.stringify(lines ? { ...data, transcript: lines } : data) })
    }} />}
  </Block>
}
