import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { StudioProps } from '../session'
import { elementKey, locateAnchor, markedAt, observeAnchors, parseAnchor, resolveAnchor, shadeAnchors, threadEvent, type Edge, type Marker } from './anchors'
import { useDiscussion } from './discussion'
import { Around } from './Picker'
import { Entry, Messages } from './Talk'
import './anchors.css'

type Spot = { left: number; above: number; below: number }

function spotOf(marker: Marker): Spot {
  const boxes = marker.range && [...marker.range.getClientRects()], last = boxes?.[boxes.length - 1]
  if (boxes && last) return { left: last.left, above: boxes[0].top, below: last.bottom }
  return { left: marker.foot?.x ?? marker.x, above: marker.above ?? marker.y, below: marker.foot?.y ?? marker.below ?? marker.y }
}

/** Where the text leaves no column for notes, a comment is written and read right under what it is about. */
export default function Beside({ session, selection, clear, focus, draft, answering }: {
  session: StudioProps
  selection?: { anchor: string; quote: string; label?: string }
  clear: () => void
  /** A discussion to open, chosen on a board. */
  focus?: { id: string }
  /** Kept outside, so that looking at the list of comments loses no words. */
  draft: { current: string }
  /** Comments are what is being written now, so an open discussion takes the keyboard. Escape then closes it first. */
  answering?: boolean
}) {
  const { comments, error, names, post, resolve, retry, unsent } = useDiscussion(session)
  const [open, show] = useState<string>()
  const [text, write] = useState(draft.current)
  const [answers, answer] = useState<Record<string, string>>({})
  const [places, place] = useState(new Map<string, Marker | null | undefined>())
  const [spot, move] = useState<Spot>()
  const [box, frame] = useState<Edge>()
  const [at, set] = useState<{ left: number; top: number }>()
  const [late, wait] = useState(false)
  const root = useRef<HTMLSpanElement>(null), card = useRef<HTMLElement>(null)
  const surface = () => root.current?.closest('.if-surface') ?? null
  const canWrite = session.access !== 'read'
  const threads = useMemo(() => comments?.filter(item => !item.parentId && !item.resolved) ?? [], [comments])
  const opened = selection ? undefined : threads.find(item => item.id === open)
  // Several discussions can stand on one shape, and one mark stands for them all.
  const shape = (value?: string) => { const anchor = parseAnchor(value); return anchor?.kind === 'board' ? anchor.id : undefined }
  const shown = !opened ? [] : threads.filter(item => item === opened || !!shape(opened.anchor) && shape(item.anchor) === shape(opened.anchor))
  const anchor = selection?.anchor ?? opened?.anchor
  const subject = selection || opened

  useEffect(() => { draft.current = text }, [text])
  useEffect(() => { if (selection) show(undefined) }, [selection])
  // Only a press made from now on counts, not the one that was answered before the list of comments was looked at.
  const asked = useRef(focus)
  useEffect(() => {
    if (!focus || focus === asked.current) return
    asked.current = focus
    if (!text.trim()) clear()
    show(focus.id)
  }, [focus])

  // Before the place is looked up, or what was just found would be lost.
  useLayoutEffect(() => {
    move(undefined)
    frame(undefined)
    set(undefined)
    wait(false)
    if (!anchor && !subject) return
    // The words may be gone. The card then stands at the side instead of waiting for them.
    const timer = setTimeout(() => wait(true), 500)
    return () => clearTimeout(timer)
  }, [anchor])
  useLayoutEffect(() => {
    const node = surface()
    if (!node) return
    return observeAnchors(node, () => {
      const next = new Map<string, Marker | null | undefined>()
      threads.forEach(item => next.set(item.id, locateAnchor(node, item.anchor)))
      place(next)
      const marker = anchor && (locateAnchor(node, anchor) ?? resolveAnchor(node, anchor))
      // What is scrolled away for a moment keeps the place it had.
      if (marker) move(spotOf(marker))
      frame(marker ? marker.box : undefined)
    })
  }, [threads, anchor])
  useLayoutEffect(() => {
    const node = card.current, area = surface()?.getBoundingClientRect()
    if (!node || !area || !spot && !late) return
    const put = () => {
      const { offsetWidth: width, offsetHeight: height } = node
      // A phone's keyboard leaves less of the screen than the page thinks.
      const floor = Math.min(area.bottom, (visualViewport?.height ?? innerHeight) + (visualViewport?.offsetTop ?? 0)) - 8, ceiling = area.top + 8
      const want = spot ?? { left: area.right - width - 16, above: area.top + 56, below: area.top + 56 }
      const under = want.below + 8, over = want.above - height - 8
      const top = under + height <= floor || over < ceiling ? under : over
      const next = { left: Math.max(area.left + 8, Math.min(want.left, area.right - width - 8)), top: Math.max(ceiling, Math.min(top, floor - height)) }
      set(old => old && Math.abs(old.left - next.left) < .5 && Math.abs(old.top - next.top) < .5 ? old : next)
    }
    put()
    const observer = new ResizeObserver(put)
    observer.observe(node)
    visualViewport?.addEventListener('resize', put)
    return () => { observer.disconnect(); visualViewport?.removeEventListener('resize', put) }
  }, [spot, late, subject])

  // Discussed words are shaded where they stand. A web page does that itself.
  useEffect(() => {
    const node = surface()
    if (!node) return
    shadeAnchors(node, [...threads.map(item => item.anchor), selection?.anchor], anchor)
    return () => shadeAnchors(node, [])
  }, [threads, selection, anchor])
  useLayoutEffect(() => {
    const node = surface()
    if (!node || !CSS.highlights || typeof Highlight === 'undefined') return
    const ranges = [...places].flatMap(([id, marker]) => marker?.range && id !== open ? [marker.range] : [])
    const current = anchor ? locateAnchor(node, anchor)?.range : undefined
    CSS.highlights.set('ink-threads', new Highlight(...ranges))
    if (current) CSS.highlights.set('ink-discussion', new Highlight(current))
    return () => { CSS.highlights.delete('ink-threads'); CSS.highlights.delete('ink-discussion') }
  }, [places, open, anchor])

  // An empty box has nothing to lose. Written words stay until someone closes or sends them.
  const latest = useRef({ text, places, threads })
  latest.current = { text, places, threads }
  const leave = () => { show(undefined); if (!latest.current.text.trim()) clear() }
  useEffect(() => {
    const node = surface()
    if (!node) return
    const press = (event: Event) => {
      if (!(event.target instanceof Element) || card.current?.contains(event.target) || event.target.closest('.ink-comment-mark,.if-words,.ink-bar,.ink-shape-bar')) return
      leave()
    }
    const click = (event: Event) => {
      const { clientX, clientY, target } = event as MouseEvent
      if (!(target instanceof Element) || !target.closest('.tiptap')) return
      const hit = markedAt(latest.current.places, clientX, clientY)
      if (hit) show(hit)
    }
    const page = (event: Event) => {
      const key = (event as CustomEvent<string>).detail
      leave()
      const hit = key && latest.current.threads.find(item => { const anchor = parseAnchor(item.anchor); return anchor?.kind === 'element' && elementKey(anchor) === key })
      if (hit) show(hit.id)
    }
    document.addEventListener('pointerdown', press, true)
    node.addEventListener('click', click)
    node.addEventListener(threadEvent, page)
    return () => {
      document.removeEventListener('pointerdown', press, true)
      node.removeEventListener('click', click)
      node.removeEventListener(threadEvent, page)
    }
  }, [clear])

  // What was written stays in sight, in the place it was written.
  function send() {
    if (!text.trim() || !selection) return
    show(post(text.trim(), { anchor: selection.anchor }))
    write('')
    clear()
  }
  const cancel = () => { write(''); clear() }
  const problem = error && <p role="alert">{error}<button type="button" className="if-quiet" onClick={retry}>重试</button></p>
  const style = at ? { left: at.left, top: at.top } : { left: 0, top: 0, opacity: 0, pointerEvents: 'none' as const }

  return <><span ref={root} hidden />{box && <Around box={box} />}{selection ? <section ref={card} className="if-ui if-beside" style={style} aria-label="新评论">
    <header><blockquote>{selection.quote || selection.label || '这个图形'}</blockquote>
      <button type="button" className="if-icon" aria-label="关闭评论框" title="关闭" onClick={cancel}><X size={15} /></button></header>
    <Entry label="评论内容" placeholder="写下想法，用 @ 提及成员" names={names} pending={false} focus={selection} text={text} write={write} send={send} cancel={cancel} />
    {problem}
  </section> : shown.length > 0 && <section ref={card} className="if-ui if-beside" style={style} aria-label="讨论" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); leave() } }}>
    {shown.map(item => {
      const messages = [item, ...(comments ?? []).filter(reply => reply.parentId === item.id)]
      return <article key={item.id}>
        <Messages items={messages} unsent={unsent} />
        {canWrite && <button type="button" className="if-icon" aria-label="标记已解决" title="标记已解决" disabled={!!item.sending || !!item.failed} onClick={() => resolve(item)}><Check size={16} /></button>}
        {canWrite && <Entry label="回复内容" placeholder="回复" names={names} pending={!!item.sending || !!item.failed} focus={answering && item === opened && !item.sending ? item.id : undefined} text={answers[item.id] ?? ''} write={value => answer(old => ({ ...old, [item.id]: value }))}
          send={() => { post((answers[item.id] ?? '').trim(), { parentId: item.id }); answer(old => ({ ...old, [item.id]: '' })) }} cancel={leave} />}
      </article>
    })}
    {problem}
  </section>}</>
}
