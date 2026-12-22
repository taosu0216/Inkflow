import { useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { measure, type Styles } from './Panel'
import type { Box, Detail, Seat } from './reports'
import { current } from './trials'

// Sizes, spaces and places changed by dragging on the page. Nothing is stored until the pointer lets go.
type Point = { x: number; y: number }
const sides = ['top', 'right', 'bottom', 'left'] as const
type Grip = { key: string; kind: 'size' | 'padding' | 'gap'; x: number; y: number; side?: typeof sides[number]; property?: 'row-gap' | 'column-gap' }
type Held = { grip: Grip; from: Detail; x: number; y: number; wide?: boolean; high?: boolean }

const number = (property: string, detail: Detail) => parseFloat(current(property, detail)) || 0
const overlap = (a: number, size: number, b: number, other: number) => Math.min(a + size, b + other) - Math.max(a, b)
/** Two boxes standing side by side rather than one above the other. */
const beside = (a: Box, b: Box) => overlap(a.y, a.h, b.y, b.h) > Math.min(a.h, b.h) / 2 && overlap(a.x, a.w, b.x, b.w) < 2

function grips(detail: Detail): Grip[] {
  const { box, style } = detail
  const list: Grip[] = [{ key: 'size', kind: 'size', x: box.x + box.w, y: box.y + box.h }]
  if (!detail.svg && !detail.picture && box.w >= 48 && box.h >= 32) for (const side of sides) {
    const inside = Math.max(6, (parseFloat(style['padding-' + side] ?? '') || 0) / 2)
    const x = side === 'left' ? box.x + inside : side === 'right' ? box.x + box.w - inside : box.x + box.w / 2
    const y = side === 'top' ? box.y + inside : side === 'bottom' ? box.y + box.h - inside : box.y + box.h / 2
    list.push({ key: side, kind: 'padding', side, x, y })
  }
  detail.inner.slice(0, -1).forEach((a, i) => {
    const b = detail.inner[i + 1]!
    if (beside(a, b) && b.x >= a.x + a.w - 1)
      list.push({ key: 'gap' + i, kind: 'gap', property: 'column-gap', x: (a.x + a.w + b.x) / 2, y: Math.max(a.y, b.y) + overlap(a.y, a.h, b.y, b.h) / 2 })
    // Where a row wraps, the two have nothing above one another and there is no one gap to take hold of.
    else if (b.y >= a.y + a.h - 1 && overlap(a.x, a.w, b.x, b.w) > 0)
      list.push({ key: 'gap' + i, kind: 'gap', property: 'row-gap', x: Math.max(a.x, b.x) + overlap(a.x, a.w, b.x, b.w) / 2, y: (a.y + a.h + b.y) / 2 })
  })
  return list
}

/** What a drag this far asks for. Shift keeps the proportions, or takes all four sides; Alt takes the side across too. */
function asked(held: Held, dx: number, dy: number, event: { shiftKey: boolean; altKey: boolean }): { styles: Styles; label: string } | undefined {
  const { grip, from } = held, { box } = from
  if (grip.kind === 'size') {
    held.wide ||= Math.abs(dx) > 3
    held.high ||= Math.abs(dy) > 3
    if (!held.wide && !held.high) return
    let width = dx, height = dy
    if (event.shiftKey && box.w && box.h) {
      const scale = Math.abs(dx / box.w) > Math.abs(dy / box.h) ? (box.w + dx) / box.w : (box.h + dy) / box.h
      width = box.w * (scale - 1)
      height = box.h * (scale - 1)
    }
    const both = event.shiftKey, wide = held.wide || both, high = held.high || both
    const next = (axis: 'width' | 'height', by: number) => Math.max(1, Math.round(number(axis, from) + by))
    return {
      styles: detail => ({ ...wide && measure('width', next('width', width), detail), ...high && measure('height', next('height', height), detail) }),
      label: Math.max(1, Math.round(box.w + (wide ? width : 0))) + ' × ' + Math.max(1, Math.round(box.h + (high ? height : 0))),
    }
  }
  if (grip.kind === 'gap') {
    const value = Math.max(0, Math.round(number(grip.property!, from) + (grip.property === 'column-gap' ? dx : dy)))
    return { styles: () => ({ [grip.property!]: value + 'px' }), label: '间隔 ' + value }
  }
  const side = grip.side!, at = sides.indexOf(side)
  const value = Math.max(0, Math.round(number('padding-' + side, from) + (side === 'left' ? dx : side === 'right' ? -dx : side === 'top' ? dy : -dy)))
  const taken = event.shiftKey ? sides : event.altKey ? [side, sides[(at + 2) % 4]!] : [side]
  return { styles: () => Object.fromEntries(taken.map(name => ['padding-' + name, value + 'px'])), label: '内边距 ' + value }
}

const names = { size: '拖动改大小', padding: '拖动改内边距', gap: '拖动改间隔' }

export function Handles({ detail, near, change, end, tap }: {
  detail: Detail
  /** Whether the pointer is over the element. The inner handles stay out of the way until then. */
  near: boolean
  change: (styles: Styles, from: Detail) => void
  end: () => void
  /** A handle pressed and let go without a drag is a press on the page. */
  tap: (event: MouseEvent) => void
}) {
  const held = useRef<Held>(null), dragged = useRef(false)
  const [label, say] = useState<{ text: string; x: number; y: number; key: string }>()
  function down(event: PointerEvent, grip: Grip) {
    if (event.button) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    held.current = { grip, from: detail, x: event.clientX, y: event.clientY }
    dragged.current = false
  }
  function move(event: PointerEvent) {
    const now = held.current
    if (!now) return
    const next = asked(now, event.clientX - now.x, event.clientY - now.y, event)
    if (!next) return
    dragged.current = true
    change(next.styles, now.from)
    say({ text: next.label, key: now.grip.key, x: now.grip.x + event.clientX - now.x, y: now.grip.y + event.clientY - now.y })
  }
  function up() {
    if (!held.current) return
    held.current = null
    say(undefined)
    end()
  }
  const list = grips(detail)
  // The one in hand stays, even if the change has made the element too small to offer it.
  if (label && held.current && !list.some(grip => grip.key === label.key)) list.push(held.current.grip)
  return <div className="if-edit-handles" data-near={near || !!label || undefined}>
    {list.map(grip => <i key={grip.key} className={'is-' + grip.kind + (grip.property === 'row-gap' || grip.side === 'top' || grip.side === 'bottom' ? ' is-flat' : '') + (label?.key === grip.key ? ' is-held' : '')}
      title={names[grip.kind]} style={{ left: grip.x, top: grip.y }} onPointerDown={event => down(event, grip)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={event => { if (!dragged.current) tap(event) }} />)}
    {label && <b style={{ left: label.x, top: label.y }}>{label.text}</b>}
  </div>
}

export const movable = (detail?: Detail) => !!detail?.seat && detail.seat.visible.length > 1 && detail.seat.visible.includes(detail.seat.at)

/** Where a drop here would put the element among those that can be seen, and the line that shows it. */
export function drop({ boxes }: Seat, at: Point) {
  const away = (box: Box) => Math.hypot(Math.max(box.x - at.x, 0, at.x - box.x - box.w), Math.max(box.y - at.y, 0, at.y - box.y - box.h))
  const i = boxes.reduce((best, box, n) => away(box) < away(boxes[best]!) ? n : best, 0), box = boxes[i]!
  const across = [boxes[i - 1], boxes[i + 1]].some(other => other && beside(box, other))
  const before = across ? at.x < box.x + box.w / 2 : at.y < box.y + box.h / 2
  const other = boxes[before ? i - 1 : i + 1], next = other && beside(box, other) === across ? other : undefined
  const [start, size] = across ? [box.x, box.w] : [box.y, box.h]
  const edge = before ? start : start + size
  const gapped = next ? (edge + (across ? (before ? next.x + next.w : next.x) : before ? next.y + next.h : next.y)) / 2 : edge + (before ? -3 : 3)
  const line: Box = across ? { x: gapped - 1.5, y: box.y, w: 3, h: box.h } : { x: box.x, y: gapped - 1.5, w: box.w, h: 3 }
  return { to: before ? i : i + 1, line }
}

/** The old places in their new order, or nothing when the element would stay put. `to` counts among the visible ones. */
export function moved(seat: Seat, to: number) {
  const self = seat.visible.indexOf(seat.at)
  if (self < 0 || to < 0 || to > seat.visible.length || to === self || to === self + 1) return
  const order = [...seat.order], [taken] = order.splice(seat.at, 1)
  const before = to < seat.visible.length ? seat.visible[to]! : seat.visible.at(-1)! + 1
  order.splice(before > seat.at ? before - 1 : before, 0, taken!)
  return order
}
