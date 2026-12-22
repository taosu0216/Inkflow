import type { BoardShape } from './model.ts'

export type Point = { x: number; y: number }
export type View = Point & { zoom: number }
export type Bounds = Point & { w: number; h: number }
type Turned = Bounds & { rotation?: number; bend?: number }

export const fromScreen = (p: Point, v: View) => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom })
export const toScreen = (p: Point, v: View) => ({ x: p.x * v.zoom + v.x, y: p.y * v.zoom + v.y })
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
export const center = (s: Bounds) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 })
export const isBox = (s: Pick<BoardShape, 'type'>) => s.type !== 'arrow' && s.type !== 'line' && s.type !== 'pen'

export function rotate(point: Point, origin: Point, degrees = 0): Point {
  if (!degrees) return point
  const angle = degrees * Math.PI / 180
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const dx = point.x - origin.x, dy = point.y - origin.y
  return { x: origin.x + dx * cos - dy * sin, y: origin.y + dx * sin + dy * cos }
}

export function zoomAt(view: View, pointer: Point, scale: number): View {
  const anchor = fromScreen(pointer, view)
  const zoom = Math.max(0.02, Math.min(6, scale))
  return { x: pointer.x - anchor.x * zoom, y: pointer.y - anchor.y * zoom, zoom }
}

export function rect(start: Point, end: Point): Bounds {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y) }
}

/** The middle of a connector, displaced to one side of its straight line. */
export function curve({ x, y, w, h, bend = 0 }: Turned) {
  const length = Math.hypot(w, h) || 1
  const middle = { x: x + w / 2 + bend * h / length, y: y + h / 2 - bend * w / length }
  // A quadratic curve passes halfway between its control point and its chord.
  return { middle, control: { x: middle.x * 2 - x - w / 2, y: middle.y * 2 - y - h / 2 } }
}

/** The upright box that contains every item, including turned shapes and curved connectors. */
export function bounds(items: Turned[]): Bounds {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity
  for (const s of items) {
    const points = [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y + s.h }]
    if (s.rotation) {
      points.push({ x: s.x + s.w, y: s.y }, { x: s.x, y: s.y + s.h })
      const origin = center(s)
      points.forEach((point, i) => { points[i] = rotate(point, origin, s.rotation) })
    }
    if (s.bend) points.push(curve(s).middle)
    for (const p of points) {
      x = Math.min(x, p.x)
      y = Math.min(y, p.y)
      right = Math.max(right, p.x)
      bottom = Math.max(bottom, p.y)
    }
  }
  return { x, y, w: right - x, h: bottom - y }
}

export function fitView(items: Turned[], width: number, height: number, { top, bottom } = { top: 120, bottom: 120 }): View {
  const middle = (height + top - bottom) / 2
  if (!items.length) return { x: width / 2, y: middle, zoom: 1 }
  const box = bounds(items)
  const zoom = Math.max(0.02, Math.min(1, (width - 56) / (box.w || 1), (height - top - bottom) / (box.h || 1)))
  return { x: (width - box.w * zoom) / 2 - box.x * zoom, y: middle - (box.y + box.h / 2) * zoom, zoom }
}

/** Corners as fractions of the shape's box. Curved shapes return nothing. */
export function corners(type: BoardShape['type']): [number, number][] | undefined {
  if (type === 'diamond') return [[.5, 0], [1, .5], [.5, 1], [0, .5]]
  if (type === 'triangle') return [[.5, 0], [1, 1], [0, 1]]
  if (type === 'hexagon') return [[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]]
  if (type === 'star') {
    const raw = Array.from({ length: 10 }, (_, i): [number, number] => {
      const radius = i % 2 ? .46 : 1, angle = -Math.PI / 2 + i * Math.PI / 5
      return [Math.cos(angle) * radius, Math.sin(angle) * radius]
    })
    const xs = raw.map(p => p[0]), ys = raw.map(p => p[1])
    const left = Math.min(...xs), top = Math.min(...ys)
    const width = Math.max(...xs) - left, height = Math.max(...ys) - top
    return raw.map(([x, y]) => [(x - left) / width, (y - top) / height])
  }
}

// Where a line from the shape's centre towards a target leaves its outline.
function edge(s: BoardShape, target: Point) {
  const c = center(s)
  const local = rotate(target, c, -(s.rotation ?? 0))
  const dx = local.x - c.x, dy = local.y - c.y
  const outline = corners(s.type)
  let factor = 0
  if (outline) {
    outline.forEach(([ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length]
      const px = (ax - .5) * s.w, py = (ay - .5) * s.h
      const ex = (bx - ax) * s.w, ey = (by - ay) * s.h
      const cross = dx * ey - dy * ex
      if (!cross) return
      const along = (px * ey - py * ex) / cross, across = (px * dy - py * dx) / cross
      if (along > 0 && across >= -1e-9 && across <= 1 + 1e-9) factor = Math.max(factor, along)
    })
  } else {
    const round = s.type === 'ellipse' || s.type === 'cloud'
    const span = round ? Math.hypot(dx / s.w, dy / s.h) : Math.max(Math.abs(dx / s.w), Math.abs(dy / s.h))
    factor = span ? 0.5 / span : 0
  }
  return rotate({ x: c.x + dx * factor, y: c.y + dy * factor }, c, s.rotation)
}

export function anchoredArrow(arrow: BoardShape, shapes: BoardShape[] | Map<string, BoardShape>): BoardShape {
  if ((arrow.type !== 'arrow' && arrow.type !== 'line') || (!arrow.from && !arrow.to)) return arrow
  const find = (id?: string) => id === undefined ? undefined : shapes instanceof Map ? shapes.get(id) : shapes.find(s => s.id === id)
  const from = find(arrow.from)
  const to = find(arrow.to)
  const endpoint = { x: arrow.x + arrow.w, y: arrow.y + arrow.h }
  const first = from ? center(from) : arrow, last = to ? center(to) : endpoint
  // A curved line leaves each shape in the direction of the curve.
  const via = arrow.bend ? curve({ x: first.x, y: first.y, w: last.x - first.x, h: last.y - first.y, bend: arrow.bend }).control : undefined
  const start = from ? edge(from, via ?? last) : arrow
  const end = to ? edge(to, via ?? first) : endpoint
  return { ...arrow, x: start.x, y: start.y, w: end.x - start.x, h: end.y - start.y }
}

export function inside(s: BoardShape, point: Point) {
  const p = rotate(point, center(s), -(s.rotation ?? 0))
  return p.x >= s.x && p.y >= s.y && p.x <= s.x + s.w && p.y <= s.y + s.h
}

export function anchorAt(shapes: BoardShape[], point: Point) {
  // A frame is a backdrop. Its contents take precedence, even when they were drawn earlier.
  const targets = shapes.filter(s => isBox(s) && inside(s, point))
  return (targets.findLast(s => s.type !== 'frame') ?? targets.at(-1))?.id
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

/** Resize a box in its own turned axes. The opposite edge or corner stays where it was. */
export function resizeBox<T extends Turned>(s: T, handle: Handle, to: Point, min: { w: number; h: number },
  { ratio = false, centered = false } = {}): T {
  const origin = center(s), angle = s.rotation ?? 0
  const p = rotate(to, origin, -angle)
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0
  const fixed = { x: origin.x - (centered ? 0 : sx * s.w / 2), y: origin.y - (centered ? 0 : sy * s.h / 2) }
  const factor = centered ? 2 : 1
  let w = sx ? Math.max(min.w, (p.x - fixed.x) * sx * factor) : s.w
  let h = sy ? Math.max(min.h, (p.y - fixed.y) * sy * factor) : s.h
  if (ratio) {
    const scale = Math.max(sx ? w / s.w : 0, sy ? h / s.h : 0, min.w / s.w, min.h / s.h)
    w = s.w * scale
    h = s.h * scale
  }
  const middle = rotate({
    x: fixed.x + (centered ? 0 : sx * w / 2), y: fixed.y + (centered ? 0 : sy * h / 2),
  }, origin, angle)
  return { ...s, x: middle.x - w / 2, y: middle.y - h / 2, w, h }
}

export type Guide = { from: Point; to: Point }

/** Pull a moving box onto the edges and centres of its neighbours. */
export function snap(box: Bounds, others: Bounds[], reach: number, edges: { x?: number[]; y?: number[] } = {}) {
  const guides: Guide[] = []
  const shift = { x: 0, y: 0 }
  for (const axis of ['x', 'y'] as const) {
    const size = axis === 'x' ? 'w' : 'h'
    const across = axis === 'x' ? 'y' : 'x', depth = axis === 'x' ? 'h' : 'w'
    let best = reach, found: { at: number; other: Bounds } | undefined
    for (const other of others) {
      for (const theirs of [0, .5, 1]) {
        const at = other[axis] + other[size] * theirs
        for (const mine of edges[axis] ?? [0, .5, 1]) {
          const gap = at - box[axis] - box[size] * mine
          if (Math.abs(gap) >= best) continue
          best = Math.abs(gap)
          shift[axis] = gap
          found = { at, other }
        }
      }
    }
    if (!found) continue
    const low = Math.min(box[across], found.other[across])
    const high = Math.max(box[across] + box[depth], found.other[across] + found.other[depth])
    guides.push(axis === 'x' ? { from: { x: found.at, y: low }, to: { x: found.at, y: high } }
      : { from: { x: low, y: found.at }, to: { x: high, y: found.at } })
  }
  return { shift, guides }
}

export type Arrange = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down'

/** Offsets that line up or evenly space several shapes. Connectors follow their targets. */
export function arrange(shapes: BoardShape[], how: Arrange): Map<string, Point> {
  const items = shapes.map(shape => ({ id: shape.id, box: bounds([shape]) }))
  const all = bounds(items.map(item => item.box))
  const moves = new Map<string, Point>()
  if (how === 'across' || how === 'down') {
    const axis = how === 'across' ? 'x' : 'y', size = how === 'across' ? 'w' : 'h'
    items.sort((a, b) => a.box[axis] - b.box[axis])
    const used = items.reduce((sum, item) => sum + item.box[size], 0)
    const gap = (all[size] - used) / Math.max(1, items.length - 1)
    let at = all[axis]
    for (const { id, box } of items) {
      moves.set(id, { x: 0, y: 0, [axis]: at - box[axis] })
      at += box[size] + gap
    }
    return moves
  }
  const horizontal = how === 'left' || how === 'center' || how === 'right'
  const part = how === 'left' || how === 'top' ? 0 : how === 'center' || how === 'middle' ? .5 : 1
  for (const { id, box } of items) {
    moves.set(id, horizontal ? { x: all.x + (all.w - box.w) * part - box.x, y: 0 }
      : { x: 0, y: all.y + (all.h - box.h) * part - box.y })
  }
  return moves
}

export type Layer = 'front' | 'forward' | 'backward' | 'back'

/** New order values for the chosen shapes. Everybody else's order stays untouched. */
export function relayer(shapes: BoardShape[], ids: string[], to: Layer): Map<string, number> {
  const chosen = shapes.filter(s => ids.includes(s.id)), rest = shapes.filter(s => !ids.includes(s.id))
  const orders = new Map<string, number>()
  if (!chosen.length || !rest.length) return orders
  const at = (s?: BoardShape) => s?.order ?? 0
  const up = to === 'front' || to === 'forward'
  const edgeOf = up ? shapes.indexOf(chosen.at(-1)!) : shapes.indexOf(chosen[0])
  const step = up ? rest.findIndex(s => shapes.indexOf(s) > edgeOf) : rest.findLastIndex(s => shapes.indexOf(s) < edgeOf)
  const slot = to === 'front' ? rest.length : to === 'back' ? 0 : step < 0 ? (up ? rest.length : 0) : up ? step + 1 : step
  const below = rest[slot - 1], above = rest[slot]
  const low = below ? at(below) : at(above) - 1 - chosen.length
  const high = above ? at(above) : at(below) + 1 + chosen.length
  chosen.forEach((s, i) => orders.set(s.id, low + (high - low) * (i + 1) / (chosen.length + 1)))
  return orders
}
