import { useContext, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { ExternalLink } from 'lucide-react'
import { action, placeMenu } from './action'
import { DocumentContext } from './blocks'
import { fresh } from './fresh'

type Source = { title: string; href?: string; quote?: string }
/** Only a web address is ever followed, whatever the document holds. */
export function webAddress(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value.trim()) ? value.trim() : 'https://' + value.trim())
    return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined
  } catch { return }
}
const site = (href: string) => new URL(href).hostname.replace(/^www\./, '')

/** Where a sentence comes from: a small label after it. The words it rests on show when someone points at it. */
export function CiteNode({ node, editor, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const source: Source = { title: String(node.attrs.title ?? ''), href: webAddress(node.attrs.href), quote: node.attrs.quote || undefined }
  const [state, show] = useState<'look' | 'edit' | undefined>(() => {
    if (!editing || !fresh.cite || source.title) return
    fresh.cite = false
    return 'edit'
  })
  const label = useRef<HTMLSpanElement>(null), timer = useRef<number>(undefined)
  const more = !!(source.href || source.quote)
  useEffect(() => () => clearTimeout(timer.current), [])
  // Moving from the label to the card crosses a gap.
  const soon = (next: typeof state, wait: number) => { clearTimeout(timer.current); timer.current = window.setTimeout(() => show(now => now === 'edit' ? now : next), wait) }
  const hover = { onPointerEnter: (event: PointerEvent) => { if (event.pointerType === 'mouse' && more) soon('look', 120) }, onPointerLeave: (event: PointerEvent) => { if (event.pointerType === 'mouse') soon(undefined, 180) } }
  const close = () => { clearTimeout(timer.current); show(undefined) }
  const press = () => { clearTimeout(timer.current); if (editing) show('edit'); else if (more) show(state && !matchMedia('(hover: hover)').matches ? undefined : 'look') }
  const letters = Array.from(source.title)
  return <NodeViewWrapper as="span" className="ink-cite" contentEditable={false}>
    {/* Words of the line rather than a box in it, so that a comma after it never starts a line. */}
    <span ref={label} role="button" tabIndex={0} aria-haspopup={editing || more ? 'dialog' : undefined} aria-expanded={!!state} aria-label={'来源：' + (source.title || '还没填写')} data-empty={!source.title || undefined}
      {...hover} onFocus={event => { if (more && event.currentTarget.matches(':focus-visible')) soon('look', 0) }} onBlur={() => soon(undefined, 120)}
      onKeyDown={event => { if (event.key !== 'Enter' && event.key !== ' ') return; event.preventDefault(); event.stopPropagation(); press() }} onClick={press}>{letters.length > 16 ? letters.slice(0, 15).join('') + '…' : source.title || '来源'}</span>
    {state && label.current && <Card anchor={label.current} source={source} editing={state === 'edit'} hover={hover} close={close}
      save={next => {
        if (!next.title && !next.href && !next.quote) action(editor, deleteNode)
        else if (JSON.stringify(next) !== JSON.stringify(source)) action(editor, () => updateAttributes({ title: next.title || (next.href ? site(next.href) : '来源'), href: next.href ?? null, quote: next.quote ?? null }))
      }} done={() => { close(); editor.commands.focus() }} remove={() => { action(editor, deleteNode); editor.commands.focus() }} />}
  </NodeViewWrapper>
}

function Card({ anchor, source, editing, hover, close, save, done, remove }: {
  anchor: HTMLElement; source: Source; editing: boolean; hover: object; close: () => void; save: (source: Source) => void; done: () => void; remove: () => void
}) {
  const box = useRef<HTMLFormElement>(null), host = anchor.closest<HTMLElement>('.ink-native') ?? document.body
  const [place, setPlace] = useState<{ left: number; top: number }>()
  const [problem, warn] = useState(''), [, follow] = useState(0)
  useLayoutEffect(() => {
    const node = box.current!, next = placeMenu(anchor.getBoundingClientRect(), host.getBoundingClientRect(), { width: node.offsetWidth, height: node.offsetHeight })
    if (next.left !== place?.left || next.top !== place.top) setPlace(next)
  })
  useLayoutEffect(() => { if (place && editing) box.current!.querySelector('input')?.focus({ preventScroll: true }) }, [!!place, editing])
  /** Says what is wrong and stays open, or stores what was typed. */
  const keep = () => {
    const data = new FormData(box.current!), text = (name: string) => String(data.get(name) ?? '').trim()
    const href = webAddress(text('href'))
    if (text('href') && !href) { warn('请填写网页地址，如 https://example.com。'); return false }
    save({ title: text('title'), ...href && { href }, ...text('quote') && { quote: text('quote') } })
    return true
  }
  const latest = useRef({ keep, close, editing })
  latest.current = { keep, close, editing }
  useEffect(() => {
    const outside = (event: Event) => {
      if (box.current?.contains(event.target as Node) || anchor.contains(event.target as Node)) return
      const { keep, close, editing } = latest.current
      if (!editing || keep()) close()
    }
    const page = anchor.closest('.ink-page'), moved = () => { if (latest.current.editing) follow(count => count + 1); else latest.current.close() }
    document.addEventListener('pointerdown', outside, true)
    page?.addEventListener('scroll', moved)
    return () => { document.removeEventListener('pointerdown', outside, true); page?.removeEventListener('scroll', moved) }
  }, [anchor])
  const stop = (event: { stopPropagation(): void }) => event.stopPropagation()
  const leaving = (event: FocusEvent) => { if (!editing && !box.current!.contains(event.relatedTarget)) close() }
  return createPortal(<form ref={box} className="ink-menu ink-source" role="dialog" aria-label={editing ? '编辑来源' : '来源'} style={place ?? { left: 0, top: 0, opacity: 0 }} noValidate {...hover}
    onSubmit={event => { event.preventDefault(); if (keep()) done() }} onPaste={stop} onCopy={stop} onCut={stop} onMouseDown={stop} onClick={stop} onBlur={leaving}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape') { event.preventDefault(); if (editing && !source.title) remove(); else done() }
    }}>
    {editing ? <>
      <input name="title" aria-label="来源名称" placeholder="来源名称，如 财报 2025" maxLength={120} defaultValue={source.title} />
      <input name="href" type="url" inputMode="url" aria-label="网页地址" placeholder="网页地址" maxLength={2000} defaultValue={source.href} onChange={() => warn('')} />
      <textarea name="quote" aria-label="原文" placeholder="原文里的那句话" maxLength={1000} rows={3} defaultValue={source.quote} />
      {problem && <p role="alert">{problem}</p>}
      <footer><button type="button" onClick={remove}>删除</button><button type="submit">完成</button></footer>
    </> : <>
      {source.quote && <q>{source.quote}</q>}
      {source.href ? <a href={source.href} target="_blank" rel="noopener noreferrer nofollow"><b>{source.title}</b><span>{site(source.href)}<ExternalLink size={12} /></span></a> : <b>{source.title}</b>}
    </>}
  </form>, host)
}
