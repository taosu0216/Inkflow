// Dragging the rows of the list, by mouse or by a long press. The browser's own drag does not work under a finger.
import { useCallback, useEffect, useRef, useState, type PointerEvent as Press, type RefObject } from 'react'

export type Dragged = { kind: 'work' | 'project' | 'pin'; id: string; label: string }
/** `before` names what the thing lands in front of. Null is the end, and nothing is the top of a project still folded. */
export type Drop = { project?: string; before?: string | null }
/** Where it would land: a line between two rows, or a folded project to go into. */
export type Aim = { drop: Drop; line?: { top: number; left: number; width: number }; into?: string }

const middle = (box: DOMRect, y: number) => y > box.top + box.height / 2
const line = (box: DOMRect, below: boolean) => ({ top: (below ? box.bottom : box.top) - 1, left: box.left, width: box.width })

/** Read off the page, so that what is under the pointer is what gets it. */
function aim(list: HTMLElement, item: Dragged, x: number, y: number): Aim | undefined {
  const frame = list.getBoundingClientRect()
  // Well away from the list means: leave it where it was.
  if (x > frame.right + 60 || x < frame.left - 60) return
  const under = document.elementFromPoint(Math.min(Math.max(x, frame.left + 40), frame.right - 40), Math.min(Math.max(y, frame.top + 2), frame.bottom - 2))
  const all = (within: HTMLElement, name: 'work' | 'block' | 'pin') => [...within.querySelectorAll<HTMLElement>(`[data-${name}]`)].filter(node => node.dataset[name] !== item.id)
  if (item.kind === 'pin') {
    const row = under?.closest<HTMLElement>('[data-pin]')
    if (!row || row.dataset.pin === item.id) return
    const box = row.getBoundingClientRect(), below = middle(box, y), others = all(list, 'pin')
    return { drop: { before: others[others.indexOf(row) + (below ? 1 : 0)]?.dataset.pin ?? null }, line: line(box, below) }
  }
  const block = under?.closest<HTMLElement>('[data-block]')
  if (!block) return
  if (item.kind === 'project') {
    if (block.dataset.block === item.id) return
    const box = block.getBoundingClientRect(), below = middle(box, y), others = all(list, 'block')
    return { drop: { before: others[others.indexOf(block) + (below ? 1 : 0)]?.dataset.block ?? null }, line: line(box, below) }
  }
  const project = block.dataset.block!, rows = all(block, 'work')
  const row = under!.closest<HTMLElement>('[data-work]')
  if (row) {
    if (row.dataset.work === item.id) return
    const box = row.getBoundingClientRect(), below = middle(box, y)
    return { drop: { project, before: rows[rows.indexOf(row) + (below ? 1 : 0)]?.dataset.work ?? null }, line: line(box, below) }
  }
  if (block.dataset.open === undefined) return { drop: { project }, into: project }
  // On the name of an open project, or on its empty line: the top of it.
  const head = block.firstElementChild!.getBoundingClientRect()
  return { drop: { project, before: rows[0]?.dataset.work ?? null }, line: { ...line(head, true), left: head.left + 14, width: head.width - 14 } }
}

export function useDrag(list: RefObject<HTMLElement | null>, drop: (item: Dragged, at: Drop) => void, unfold: (project: string) => void) {
  const [held, show] = useState<{ item: Dragged; aim?: Aim }>()
  const ghost = useRef<HTMLDivElement>(null)
  const lifting = useRef(false), release = useRef<() => void>(undefined)
  const latest = useRef({ drop, unfold })
  latest.current = { drop, unfold }
  useEffect(() => () => release.current?.(), [])
  // A finger that holds a row moves the row, not the list under it. The listener has to be there before the touch.
  const surface = useCallback((node: HTMLElement | null) => {
    if (!node) return
    const still = (event: Event) => { if (lifting.current) event.preventDefault() }
    node.addEventListener('touchmove', still, { passive: false })
    node.addEventListener('contextmenu', still)
    return () => { node.removeEventListener('touchmove', still); node.removeEventListener('contextmenu', still) }
  }, [])

  function grab(event: Press<HTMLElement>, item: Dragged) {
    if (!event.isPrimary || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return
    release.current?.()
    const pointer = event.pointerId, touch = event.pointerType === 'touch'
    const source = event.currentTarget.closest<HTMLElement>(`[data-${item.kind === 'project' ? 'block' : item.kind}]`)!
    const from = { x: event.clientX, y: event.clientY }
    let { x, y } = from, frame = 0, mark: Aim | undefined, drawn = '', resting = { project: '', since: 0 }, cancelled = false

    const tick = (now: number) => {
      const scroller = list.current
      if (!scroller) return
      const box = scroller.getBoundingClientRect(), edge = 36
      // Near the top or bottom the list comes to the pointer.
      if (y < box.top + edge) scroller.scrollTop -= Math.ceil((box.top + edge - y) / 4)
      else if (y > box.bottom - edge) scroller.scrollTop += Math.ceil((y - box.bottom + edge) / 4)
      if (ghost.current) ghost.current.style.translate = `${x + 14}px ${y + (touch ? -52 : 10)}px`
      mark = aim(scroller, item, x, y)
      // Resting on a folded project opens it.
      if (mark?.into !== resting.project) resting = { project: mark?.into ?? '', since: now }
      else if (resting.project && now - resting.since > 600) latest.current.unfold(resting.project)
      const next = JSON.stringify(mark ?? null)
      if (next !== drawn) { drawn = next; show({ item, aim: mark }) }
      frame = requestAnimationFrame(tick)
    }
    const lift = () => {
      lifting.current = true
      source.dataset.lifted = ''
      document.documentElement.classList.add('is-dragging')
      getSelection()?.removeAllRanges()
      show({ item })
      frame = requestAnimationFrame(tick)
    }
    const timer = touch ? setTimeout(lift, 380) : undefined
    const stop = () => {
      cancelAnimationFrame(frame)
      delete source.dataset.lifted
      document.documentElement.classList.remove('is-dragging')
      show(undefined)
    }
    const end = (finish: boolean) => {
      clearTimeout(timer)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', cancel)
      removeEventListener('keydown', key, true)
      release.current = undefined
      if (!lifting.current) return
      lifting.current = false
      stop()
      // The press that ends a drag is not a press on the row.
      const swallow = (click: Event) => { click.preventDefault(); click.stopPropagation() }
      addEventListener('click', swallow, true)
      setTimeout(() => removeEventListener('click', swallow, true))
      if (finish && !cancelled && mark) latest.current.drop(item, mark.drop)
    }
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return
      x = event.clientX
      y = event.clientY
      if (lifting.current) return
      const far = Math.hypot(x - from.x, y - from.y)
      // A finger that moves before the press has lasted is scrolling.
      if (touch) { if (far > 8) end(false) }
      else if (far > 4) lift()
    }
    const up = (event: PointerEvent) => { if (event.pointerId === pointer) end(true) }
    const cancel = (event: PointerEvent) => { if (event.pointerId === pointer) end(false) }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !lifting.current) return
      event.preventDefault()
      event.stopPropagation()
      // The button is still down. What happens on letting go is decided then.
      cancelled = true
      stop()
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', cancel)
    addEventListener('keydown', key, true)
    release.current = () => end(false)
  }

  return { held, ghost, surface, grab }
}
