import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Accessibility, Captions, ChevronsDownUp, GripVertical, ImageUp, Trash2 } from 'lucide-react'
import { readReviewBlock, type Attachment, type Image } from '../../../../src/review'
import { Tool } from '../../toolbar'
import { action } from '../action'
import { DocumentContext } from '../blocks'
import { FileView } from '../FileView'
import { useDraft } from '../merge'
import { Photo } from '../Photo'
import { kindOf } from './kinds'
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

/** Changes one part of the block, on top of whatever it holds at this moment. */
function useStored<T>(view: ReactNodeViewProps, type: 'image' | 'file') {
  const value = useMemo(() => { try { return readReviewBlock({ type, ...JSON.parse(String(view.node.attrs.data)) }) as T } catch { return undefined } }, [view.node.attrs.data, type])
  function write(change: Partial<T>) {
    const pos = view.editor.isDestroyed ? undefined : view.getPos()
    const node = pos === undefined ? null : view.editor.state.doc.nodeAt(pos)
    if (node?.type.name !== type) return
    const next: Record<string, unknown> = { ...JSON.parse(String(node.attrs.data)), ...change }
    for (const key of Object.keys(next)) if (next[key] === '' || next[key] === undefined || next[key] === false) delete next[key]
    delete next.type
    action(view.editor, () => view.updateAttributes({ data: JSON.stringify(next) }))
  }
  return [value, write] as const
}

/** Enter and Esc finish a line of words under a block and hand the keyboard back to the text below. */
function finish(view: ReactNodeViewProps) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    view.editor.commands.focus(view.getPos()! + view.node.nodeSize + 1)
  }
}

function Words({ view, label, value, hint, limit, save, focus, leave }: {
  view: ReactNodeViewProps; label: string; value: string; hint: string; limit: number
  save: (text: string) => void; focus?: boolean; leave: (empty: boolean) => void
}) {
  const [draft, change, commit] = useDraft(value, save)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { if (focus) field.current?.focus() }, [focus])
  return <input ref={field} className="ink-words-field" aria-label={label} placeholder={hint} maxLength={limit} value={draft}
    onChange={event => change(event.target.value)} onKeyDown={finish(view)} onBlur={() => { commit(); leave(!draft.trim()) }} />
}

export function ImageNode(view: ReactNodeViewProps) {
  const { editing, room } = useContext(DocumentContext)
  const [image, write] = useStored<Image>(view, 'image')
  const [asked, ask] = useState<'caption' | 'alt'>()
  const [dragged, drag] = useState<number>()
  const [sending, progress] = useState<string>()
  const figure = useRef<HTMLElement>(null), picker = useRef<HTMLInputElement>(null), from = useRef({ x: 0, width: 0 })
  if (!image) return <Block view={view} type="image" name="图片" label="图片"><p role="alert" className="ink-missing">这一块的内容无法读取。</p></Block>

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
      write({ src, alt: pictureName(file.name) })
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
      {editing && asked === 'alt' && <Words view={view} label="替代文字" value={image.alt} hint="给看不见图的人描述这张图" limit={300} focus save={alt => write({ alt: alt.trim() || '图片' })} leave={() => ask(undefined)} />}
      {editing && (image.caption || asked === 'caption') ? <figcaption><Words view={view} label="图注" value={image.caption ?? ''} hint="写图注" limit={300} focus={asked === 'caption'}
        save={caption => write({ caption: caption.trim() })} leave={() => ask(undefined)} /></figcaption> : image.caption && <figcaption>{image.caption}</figcaption>}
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
  if (!file) return <Block view={view} type="file" name="文件" label="文件"><p role="alert" className="ink-missing">这一块的内容无法读取。</p></Block>
  return <Block view={view} type="file" name="文件" label={file.name} tools={<>
    <Tool icon={Captions} label="说明" active={asked} onClick={() => ask(true)} />
    {kindOf(file) !== 'other' && <Tool icon={ChevronsDownUp} label="默认收起" active={!!file.folded} onClick={() => write({ folded: !file.folded })} />}
  </>}>
    <FileView file={file} rename={editing ? name => write({ name }) : undefined}
      caption={editing && (file.caption || asked) ? <p className="ink-attach-caption"><Words view={view} label="说明" value={file.caption ?? ''} hint="写一句说明" limit={300} focus={asked}
        save={caption => write({ caption: caption.trim() })} leave={() => ask(false)} /></p> : undefined} />
  </Block>
}
