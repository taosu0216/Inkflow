import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Info, X } from 'lucide-react'
import type { RoomComment } from '../../src/room/types'
import { agentLogo } from '../native/logos'
import { tint } from '../native/mark'
import { locateAnchor, observeAnchors, pickAt, pickEvent, setPicking, type Edge, type PickDetail, type Picked } from './anchors'
import './anchors.css'

const seenTip = 'inkflow.tip.comments'
const heard = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'dragstart']

/** Draws around a place in the work, never over the bars beside it. */
export function Around({ box, look }: { box: Edge; look?: 'over' | 'frame' }) {
  const node = useRef<HTMLSpanElement>(null)
  const [area, know] = useState<DOMRect>()
  useLayoutEffect(() => {
    const surface = node.current?.closest('.if-surface')
    const next = (surface?.querySelector('.ink-page, .ink-canvas, :scope > iframe') ?? surface)?.getBoundingClientRect()
    if (next && (!area || ['left', 'right', 'top', 'bottom'].some(side => next[side as 'left'] !== area[side as 'left']))) know(next)
  })
  const left = Math.max(box.left, area?.left ?? 0), top = Math.max(box.top, area?.top ?? 0)
  const width = Math.min(box.right, area?.right ?? innerWidth) - left, height = Math.min(box.bottom, area?.bottom ?? innerHeight) - top
  return <span ref={node} className="if-around" data-look={look} hidden={!area || width <= 0 || height <= 0} style={{ left, top, width, height }} />
}

/**
 * Chooses what a comment is about: a press takes the paragraph, element or shape under it, and a drag draws a frame.
 * Holding Option does the same without turning it on. On a board that key already copies what is dragged.
 */
export function Picker({ on, board, threads, annotate, openThread }: {
  on: boolean; board: boolean
  /** Open discussions to mark. A board, and a document with cards beside it, already show theirs. */
  threads?: RoomComment[]
  annotate: (picked: Picked) => void; openThread: (id: string) => void
}) {
  const root = useRef<HTMLSpanElement>(null)
  const [over, point] = useState<{ box: Edge; framing: boolean }>()
  const [marks, mark] = useState<{ thread: RoomComment; x: number; y: number }[]>([])
  const [tip, tell] = useState(() => { try { return !localStorage.getItem(seenTip) } catch { return true } })
  const latest = useRef(annotate)
  latest.current = annotate

  useLayoutEffect(() => {
    const surface = root.current?.closest('.if-surface')
    if (!surface) return
    setPicking(surface, on ? 'on' : board ? 'off' : 'held')
    return () => setPicking(surface, 'off')
  }, [on, board])

  useEffect(() => {
    const surface = root.current?.closest<HTMLElement>('.if-surface')
    if (!surface) return
    let start: { x: number; y: number; moved: boolean } | undefined, ended = false, frame = 0, shown = false
    const show = (next?: { box: Edge; framing: boolean }) => { shown = !!next; point(next) }
    const take = (picked?: Picked) => { show(); if (picked) latest.current(picked) }
    const hear = (raw: Event) => {
      const event = raw as PointerEvent, { type, clientX: x, clientY: y } = event, target = event.target as Element
      const active = on || !board && event.altKey
      const last = ended && ['mouseup', 'click'].includes(type)
      if (type === 'pointerdown' || type === 'click') ended = false
      const within = target.closest?.('.tiptap, .ink-canvas') && !target.closest('.ink-comment-mark, .ink-canvas button, .if-ui')
      if (!start && !last && (!active || !within)) { if (shown) show(); return }
      event.stopPropagation()
      const finger = event.pointerType === 'touch'
      // A finger still scrolls the page. Nothing else reaches the work.
      if (!finger || !type.startsWith('pointer')) event.preventDefault()
      if (type === 'pointerdown' && !event.button) {
        start = { x, y, moved: false }
        if (!finger) surface.setPointerCapture(event.pointerId)
      } else if (type === 'pointermove' && !finger) {
        if (start) {
          start.moved ||= Math.max(Math.abs(x - start.x), Math.abs(y - start.y)) > 6
          if (start.moved) { cancelAnimationFrame(frame); show({ framing: true, box: { left: Math.min(x, start.x), right: Math.max(x, start.x), top: Math.min(y, start.y), bottom: Math.max(y, start.y) } }) }
          return
        }
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => { const found = pickAt(surface, { x, y }); show(found && found.box.right > found.box.left ? { box: found.box, framing: false } : undefined) })
      } else if (type === 'pointercancel') { start = undefined; show() }
      else if (type === 'pointerup' && start) {
        const from = start
        start = undefined
        ended = true
        cancelAnimationFrame(frame)
        take(from.moved ? pickAt(surface, from, { x, y }) : pickAt(surface, { x, y }))
      }
    }
    const page = (event: Event) => {
      const { over, framing, picked } = (event as CustomEvent<PickDetail>).detail
      if (picked) take(picked)
      else show(over && { box: over, framing: !!framing })
    }
    const away = () => { if (!start) { cancelAnimationFrame(frame); if (shown) show() } }
    const released = (event: KeyboardEvent) => { if (event.key === 'Alt' && !on) away() }
    heard.forEach(type => surface.addEventListener(type, hear, true))
    surface.addEventListener(pickEvent, page)
    surface.addEventListener('scroll', away, true)
    surface.addEventListener('pointerleave', away)
    addEventListener('keyup', released)
    return () => {
      cancelAnimationFrame(frame)
      point(undefined)
      heard.forEach(type => surface.removeEventListener(type, hear, true))
      surface.removeEventListener(pickEvent, page)
      surface.removeEventListener('scroll', away, true)
      surface.removeEventListener('pointerleave', away)
      removeEventListener('keyup', released)
    }
  }, [on, board])

  useLayoutEffect(() => {
    const surface = root.current?.closest('.if-surface')
    if (!surface || !on || !threads?.length) { mark([]); return }
    return observeAnchors(surface, () => {
      const area = (surface.querySelector('.ink-page') ?? surface).getBoundingClientRect(), taken = new Map<string, number>()
      mark(threads.flatMap(thread => {
        const place = locateAnchor(surface, thread.anchor)
        if (!place) return []
        const words = place.range && [...place.range.getClientRects()].pop()
        const x = Math.min(words?.right ?? place.box?.right ?? place.x, area.right - 16), y = words?.top ?? place.above ?? place.y
        if (y < area.top - 4 || y > area.bottom || x < area.left) return []
        // Several about one place stand side by side.
        const key = Math.round(x / 12) + ' ' + Math.round(y / 12), before = taken.get(key) ?? 0
        taken.set(key, before + 1)
        return [{ thread, x: x - before * 22, y }]
      }))
    })
  }, [on, threads])

  const touch = matchMedia('(pointer: coarse)').matches
  return <><span ref={root} hidden />
    {over && <Around box={over.box} look={over.framing ? 'frame' : 'over'} />}
    {marks.map(({ thread: { id, author, agent }, x, y }) => <button key={id} type="button" className="ink-comment-mark if-mark" style={{ left: x, top: y }}
      title={author + ' 的评论'} aria-label={'打开 ' + author + ' 的评论'} onClick={() => openThread(id)}>
      {agent && agentLogo(author) ? <img src={agentLogo(author)} alt="" /> : <b style={{ background: tint(author) }}>{Array.from(author)[0]}</b>}</button>)}
    {on && tip && <div className="if-ui if-tip" role="status"><Info size={16} strokeWidth={1.75} />
      <p>{touch ? '点一处内容来写评论。再点一次评论按钮结束。' : board ? '点一个图形，或拖动画一个框来写评论。按 Esc 结束。' : '点一处内容，或拖动画一个框来写评论，按 Esc 结束。平时按住 Option（Windows 上是 Alt）点击或拖动，也能写评论。'}</p>
      <button type="button" className="if-icon" aria-label="不再提示" title="不再提示" onClick={() => { tell(false); try { localStorage.setItem(seenTip, '1') } catch { /* It comes back next time. */ } }}><X size={15} /></button></div>}
  </>
}
