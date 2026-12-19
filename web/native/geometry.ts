import type { BoardShape } from './model.ts'

export type Point = { x: number; y: number }
export type View = Point & { zoom: number }
export type Bounds = Point & { w: number; h: number }

export const fromScreen = (p: Point, v: View) => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom })
export const toScreen = (p: Point, v: View) => ({ x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y })

export function zoomAt(view: View, pointer: Point, scale: number): View {
  const anchor = fromScreen(pointer, view)
  const zoom = Math.max(0.02, Math.min(6, scale))
  return { x: pointer.x - anchor.x * zoom, y: pointer.y - anchor.y * zoom, zoom }
}

export function rect(start: Point, end: Point): Bounds {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y) }
}

export function bounds(items: Bounds[]): Bounds {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity
  for (const s of items) {
    x = Math.min(x, s.x, s.x + s.w)
    y = Math.min(y, s.y, s.y + s.h)
    right = Math.max(right, s.x, s.x + s.w)
    bottom = Math.max(bottom, s.y, s.y + s.h)
  }
  return { x, y, w: right - x, h: bottom - y }
}

export function fitView(items: Bounds[], width: number, height: number, { top, bottom } = { top: 120, bottom: 120 }): View {
  const middle = (height + top - bottom) / 2
  if (!items.length) return { x: width / 2, y: middle, zoom: 1 }
  const box = bounds(items)
  const zoom = Math.max(0.02, Math.min(1, (width - 56) / (box.w || 1), (height - top - bottom) / (box.h || 1)))
  return { x: (width - box.w * zoom) / 2 - box.x * zoom, y: middle - (box.y + box.h / 2) * zoom, zoom }
}

const center = (s: Bounds) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 })

function edge(s: BoardShape, target: Point) {
  const c = center(s)
  const dx = target.x - c.x, dy = target.y - c.y
  const distance = s.type === 'ellipse' ? Math.hypot(dx / s.w, dy / s.h) : Math.max(Math.abs(dx / s.w), Math.abs(dy / s.h))
  const factor = distance ? 0.5 / distance : 0
  return { x: c.x + dx * factor, y: c.y + dy * factor }
}

export function anchoredArrow(arrow: BoardShape, shapes: BoardShape[]): BoardShape {
  if (arrow.type !== 'arrow' || (!arrow.from && !arrow.to)) return arrow
  const from = shapes.find(s => s.id === arrow.from)
  const to = shapes.find(s => s.id === arrow.to)
  const endpoint = { x: arrow.x + arrow.w, y: arrow.y + arrow.h }
  const start = from ? edge(from, to ? center(to) : endpoint) : arrow
  const end = to ? edge(to, from ? center(from) : arrow) : endpoint
  return { ...arrow, x: start.x, y: start.y, w: end.x - start.x, h: end.y - start.y }
}

export function anchorAt(shapes: BoardShape[], point: Point) {
  return shapes.findLast(s => s.type !== 'arrow' && s.type !== 'pen' &&
    point.x >= s.x && point.y >= s.y && point.x <= s.x + s.w && point.y <= s.y + s.h)?.id
}
