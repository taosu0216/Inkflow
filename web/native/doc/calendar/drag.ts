import { clock, minutes, type CalendarItem } from '../../../../src/calendar'
import { addDays, between } from './dates'
import type { Patch } from './store'

export type Drag = { id: string; patch: Patch }
type Target = { date: string; minute?: number; row?: string }

/** The day under the pointer, and the time where the days are drawn by the hour. */
function under(root: HTMLElement, x: number, y: number): Target | undefined {
  const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-day]')
  if (!cell || !root.contains(cell)) return
  const date = cell.dataset.day!, hour = cell.dataset.hour
  if (hour === undefined) return { date, row: cell.dataset.slot }
  const box = cell.getBoundingClientRect()
  return { date, minute: Number(hour) * 60 + Math.round((y - box.top) / box.height * 60) }
}
const snap = (minute: number) => Math.round(minute / 30) * 30
const later = (item: CalendarItem, days: number): Patch => ({ date: addDays(item.date, days), end: item.end ? addDays(item.end, days) : null })

function moved(item: CalendarItem, mode: 'move' | 'days' | 'time', from: Target, to: Target): Patch | undefined {
  if (mode === 'days') return { end: to.date > item.date ? to.date : null }
  const start = item.start ? minutes(item.start) : undefined, long = start !== undefined && item.finish && !item.end ? minutes(item.finish) - start : 60
  if (mode === 'time') return to.minute === undefined || start === undefined ? undefined : { finish: clock(Math.min(1440, Math.max(start + 30, snap(to.minute)))) }
  if (to.minute !== undefined) {
    // Grabbed in the hours, the item keeps its place under the pointer. Brought from the line above, it starts there.
    const grip = start !== undefined && !item.end && from.minute !== undefined ? from.minute - start : 0
    const next = Math.max(0, Math.min(1440 - Math.min(long, 1440), snap(to.minute - grip)))
    return { date: to.date, end: null, start: clock(next), finish: clock(Math.min(1440, next + long)) }
  }
  // Dropped on the line over the hours, a timed item loses its time.
  if (to.row === 'allday' && start !== undefined && !item.end) return { date: to.date, start: null, finish: null }
  return later(item, between(from.date, to.date))
}

/** Follows a pressed item until it is let go. Nothing is written before then, and Escape puts it back. */
export function dragItem(root: HTMLElement, event: React.PointerEvent, item: CalendarItem, date: string, mode: 'move' | 'days' | 'time',
  preview: (drag?: Drag) => void, drop: (drag: Drag) => void, done: (dragged: boolean) => void) {
  event.preventDefault()
  const x = event.clientX, y = event.clientY
  let from: Target | undefined, drag: Drag | undefined
  function move(next: PointerEvent) {
    if (!from) {
      if (Math.hypot(next.clientX - x, next.clientY - y) < 5) return
      // Items let the pointer through while one is carried, so the day under it can be found.
      root.dataset.dragging = mode
      from = under(root, x, y) ?? { date }
      done(true)
    }
    const to = under(root, next.clientX, next.clientY)
    if (!to) return
    const patch = moved(item, mode, from, to)
    if (patch) preview(drag = { id: item.id, patch })
  }
  function end(next?: PointerEvent) {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    window.removeEventListener('keydown', key, true)
    delete root.dataset.dragging
    preview(undefined)
    if (!from) return
    // The click that follows a drag must not open anything.
    const swallow = (click: Event) => click.stopPropagation()
    window.addEventListener('click', swallow, true)
    setTimeout(() => window.removeEventListener('click', swallow, true))
    if (drag && next?.type === 'pointerup') drop(drag)
  }
  function key(pressed: KeyboardEvent) {
    if (pressed.key !== 'Escape') return
    pressed.preventDefault()
    end()
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
  window.addEventListener('keydown', key, true)
}
