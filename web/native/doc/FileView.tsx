import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Download, Maximize2 } from 'lucide-react'
import type { Attachment } from '../../../src/review'
import { preloadable } from '../../shell/preload'
import { Dialog } from './blocks'
import { useAddress, type Address } from './files/address'
import { iconOf, kindOf, sizeOf, type Kind } from './files/kinds'
import { Media, Missing } from './files/Media'
import type { Paged } from './files/sheets'
import { TextContent } from './files/Text'
import { Transcript } from './files/Transcript'
import './files.css'

// Files made of pages bring a lot of code. It is fetched when the first one comes into view.
const PagedView = preloadable(() => import('./files/PagedView'))
const waiting = <div className="ink-desk ink-desk-wait"><Missing>正在打开文件…</Missing></div>
const paged = (kind: Kind): kind is Paged => kind === 'pdf' || kind === 'word' || kind === 'slides'
type Reading = { large: boolean; paused: boolean; page: number; turn: (page: number) => void; read: () => void; label: ReactNode; tools: ReactNode }

// The page around a card changes with every keystroke. A long table or a PDF must not be laid out again for that.
const Content = memo(function Content({ kind, file, address, ...reading }: { kind: Exclude<Kind, 'other'>; file: Attachment; address: Address } & Reading) {
  if (paged(kind)) return <Suspense fallback={reading.large ? <Missing>正在打开文件…</Missing> : waiting}>
    <PagedView src={file.src} name={file.name} kind={kind} address={address} {...reading} />
  </Suspense>
  if (file.transcript && (kind === 'video' || kind === 'audio')) return <Recording kind={kind} file={file} address={address} />
  if (kind === 'image' || kind === 'video' || kind === 'audio') return <Media kind={kind} name={file.name} address={address} />
  return <TextContent kind={kind} name={file.name} size={file.size} address={address} />
})

function Recording({ kind, file, address }: { kind: 'video' | 'audio'; file: Attachment; address: Address }) {
  const [player, hold] = useState<HTMLMediaElement | null>(null)
  return <><Media kind={kind} name={file.name} address={address} hold={hold} /><Transcript lines={file.transcript!} player={player} /></>
}

/** The editor must not treat a click, a drag or a copy here as selecting or moving the whole block. The name still does. */
function guardSelection(node: HTMLElement) {
  const own = (event: Event) => {
    const target = event.target instanceof Element ? event.target : (event.target as Node).parentElement
    // A press on the backdrop of the large view is left alone, so that it still closes the view.
    return target?.nodeName !== 'DIALOG' && !!target?.closest('button,input,.ink-attach-body,dialog')
  }
  const stop = (event: Event) => { if (own(event)) event.stopPropagation() }
  const press = (event: Event) => {
    if (!own(event)) return
    event.stopPropagation()
    const block = node.closest<HTMLElement>('[draggable="true"]')
    if (!block) return
    block.draggable = false
    addEventListener('mouseup', () => { block.draggable = true }, { once: true, capture: true })
  }
  const events = ['copy', 'cut', 'dragstart'] as const
  events.forEach(name => node.addEventListener(name, stop))
  node.addEventListener('mousedown', press)
  return () => {
    events.forEach(name => node.removeEventListener(name, stop))
    node.removeEventListener('mousedown', press)
  }
}

/** Files further down are not fetched until someone scrolls there. */
function useSeen() {
  const ref = useRef<HTMLDivElement>(null)
  const [seen, see] = useState(false)
  useEffect(() => {
    if (seen) return
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) see(true) }, { rootMargin: '400px' })
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [seen])
  return [ref, seen] as const
}

/** The name changes where it stands. The ending stays, since it decides how the file is shown. */
function Name({ name, rename }: { name: string; rename?: (name: string) => void }) {
  const [editing, edit] = useState(false)
  if (!rename) return <span title={name}>{name}</span>
  if (!editing) return <span><button type="button" className="ink-attach-name" title="改名" onClick={() => edit(true)}>{name}</button></span>
  const ending = /\.[^.]+$/.exec(name)?.[0] ?? ''
  const done = (field: HTMLInputElement) => {
    const next = field.value.trim()
    edit(false)
    if (next && next !== name) rename(next.toLowerCase().endsWith(ending.toLowerCase()) ? next : next + ending)
  }
  return <input autoFocus aria-label="文件名" defaultValue={name} maxLength={200 - ending.length} onFocus={event => event.target.setSelectionRange(0, name.length - ending.length)}
    onBlur={event => done(event.target)} onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
      if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.value = name; event.currentTarget.blur() }
    }} />
}

export function FileView({ file, rename, caption }: { file: Attachment; rename?: (name: string) => void; caption?: React.ReactNode }) {
  const kind = kindOf(file), Icon = iconOf(kind, file.name), shows = kind !== 'other'
  const address = useAddress(file.src)
  const [folded, fold] = useState(!!file.folded)
  const [large, enlarge] = useState(false)
  const [page, turn] = useState(1)
  const [failed, fail] = useState(false)
  const [card, seen] = useSeen()
  useEffect(() => guardSelection(card.current!), [card])
  // The author's choice is where it starts. Opening it here changes nothing for anyone else.
  useEffect(() => fold(!!file.folded), [file.folded])

  const download = useCallback(async () => {
    fail(false)
    try {
      const link = document.createElement('a')
      link.href = await address!()
      link.download = file.name
      link.click()
    } catch { fail(true) }
  }, [address, file.name])
  const read = useCallback(() => enlarge(true), [])
  // A stack of paper stands on the page by itself. Its name and buttons are under it.
  const bare = paged(kind) && !folded && !!address, renaming = useRef(rename)
  renaming.current = rename
  const label = useMemo(() => <Name name={file.name} rename={rename && (name => renaming.current?.(name))} />, [file.name, !rename])
  const tools = useMemo(() => <span className="ink-stack-tools">
    <button type="button" aria-label="全屏查看" title="全屏查看" onClick={read}><Maximize2 size={14} /></button>
    <button type="button" aria-label="下载" title="下载整个文件" onClick={() => void download()}><Download size={15} /></button>
  </span>, [read, download])
  const content = (inLarge: boolean) => shows && (address
    ? <Content kind={kind} file={file} address={address} large={inLarge} paused={large && !inLarge} page={page} turn={turn} read={read} label={label} tools={tools} />
    : <Missing>保存作品后，才能在这里打开文件。</Missing>)

  return <div className="ink-attach" ref={card} data-kind={kind} data-bare={bare || undefined}>
    {!bare && <div className="ink-attach-bar">
      <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
      <Name name={file.name} rename={rename} />
      <small>{sizeOf(file.size)}</small>
      {shows && <button type="button" aria-expanded={!folded} aria-label={folded ? '展开' : '收起'} title={folded ? '展开' : '收起'} onClick={() => fold(!folded)}><ChevronDown size={16} /></button>}
      {shows && address && <button type="button" aria-label="全屏查看" title="全屏查看" onClick={() => enlarge(true)}><Maximize2 size={15} /></button>}
      {address && <button type="button" aria-label="下载" title="下载" onClick={() => void download()}><Download size={16} /></button>}
    </div>}
    {failed && <p role="alert" className="ink-attach-note">下载失败，请检查网络和访问权限。</p>}
    {shows && !folded && <div className="ink-attach-body">{seen && (!large || paged(kind)) ? content(false) : bare ? waiting : <div className="ink-attach-wait" />}</div>}
    {caption ?? (file.caption && <p className="ink-attach-caption">{file.caption}</p>)}
    {large && <Dialog label={file.name} close={() => enlarge(false)}>
      <div className="ink-attach-full" data-kind={kind}>{content(true)}</div>
      <footer><button type="button" onClick={() => void download()}>下载</button><button type="button" onClick={() => enlarge(false)}>关闭</button></footer>
    </Dialog>}
  </div>
}
