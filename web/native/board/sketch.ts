import type { BoardShape } from '../model.ts'
import { corners } from '../geometry.ts'

type Pair = [number, number]
const round = (n: number) => Math.round(n * 10) / 10
const at = ([x, y]: Pair) => round(x) + ' ' + round(y)

/** The same shape wobbles the same way for every reader and after every reload. */
export function wobble(seed: string) {
  let state = 2166136261
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619)
  return () => {
    state = state + 0x6d2b79f5 | 0
    let t = Math.imul(state ^ state >>> 15, 1 | state)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 2147483648 - 1
  }
}

function polygon(points: Pair[], radius: number, hand?: () => number) {
  const jitter = hand ? points.map(([x, y]): Pair => [x + hand() * 1.5, y + hand() * 1.5]) : points
  let d = ''
  jitter.forEach((a, i) => {
    const b = jitter[(i + 1) % jitter.length], c = jitter[(i + 2) % jitter.length]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const next = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1
    const r = Math.min(radius, length / 3, next / 3)
    const ux = (b[0] - a[0]) / length, uy = (b[1] - a[1]) / length
    const start: Pair = [a[0] + ux * Math.min(radius, length / 3), a[1] + uy * Math.min(radius, length / 3)]
    const end: Pair = [b[0] - ux * r, b[1] - uy * r]
    const leave: Pair = [b[0] + (c[0] - b[0]) / next * r, b[1] + (c[1] - b[1]) / next * r]
    if (!i) d = 'M' + at(start)
    if (hand) {
      const sway = Math.min(3, length * .014)
      const p = hand() * sway, q = hand() * sway
      d += ' C' + at([start[0] + ux * length * .3 - uy * p, start[1] + uy * length * .3 + ux * p]) +
        ' ' + at([end[0] - ux * length * .3 - uy * q, end[1] - uy * length * .3 + ux * q]) + ' ' + at(end)
    } else d += ' L' + at(end)
    d += ' Q' + at(b) + ' ' + at(leave)
  })
  return d + 'Z'
}

// Four arcs with uneven handles. Each touches one side of the box, so resizing never shifts the outline.
function oval(w: number, h: number, hand: () => number) {
  const slide = () => hand() * .035, reach = () => .5523 * (1 + hand() * .07)
  const top = w * (.5 + slide()), right = h * (.5 + slide()), bottom = w * (.5 + slide()), left = h * (.5 + slide())
  return 'M' + at([top, 0]) +
    ' C' + at([top + (w - top) * reach(), 0]) + ' ' + at([w, right - right * reach()]) + ' ' + at([w, right]) +
    ' C' + at([w, right + (h - right) * reach()]) + ' ' + at([bottom + (w - bottom) * reach(), h]) + ' ' + at([bottom, h]) +
    ' C' + at([bottom - bottom * reach(), h]) + ' ' + at([0, left + (h - left) * reach()]) + ' ' + at([0, left]) +
    ' C' + at([0, left - left * reach()]) + ' ' + at([top - top * reach(), 0]) + ' ' + at([top, 0]) + 'Z'
}

function cloud(w: number, h: number, hand: () => number) {
  const count = Math.max(7, Math.min(13, Math.round((w + h) / 34)))
  const inset = Math.min(w, h) * .11
  const points = Array.from({ length: count }, (_, i): Pair => {
    const angle = -Math.PI / 2 + (i + hand() * .16) / count * Math.PI * 2
    return [w / 2 + Math.cos(angle) * (w / 2 - inset), h / 2 + Math.sin(angle) * (h / 2 - inset)]
  })
  return 'M' + at(points[0]) + points.map((point, i) => {
    const next = points[(i + 1) % count]
    const radius = round(Math.hypot(next[0] - point[0], next[1] - point[1]) * .56)
    return ' A' + radius + ' ' + radius + ' 0 0 1 ' + at(next)
  }).join('') + 'Z'
}

export function outline({ id, type, w, h, stroke }: BoardShape) {
  const hand = stroke === 'draw' ? wobble(id) : undefined
  if (type === 'cloud') return cloud(w, h, wobble(id))
  if (type === 'ellipse') return hand ? oval(w, h, hand)
    : 'M0 ' + round(h / 2) + ' a' + round(w / 2) + ' ' + round(h / 2) + ' 0 1 1 ' + round(w) + ' 0 a' + round(w / 2) + ' ' + round(h / 2) + ' 0 1 1 ' + -round(w) + ' 0Z'
  const points = corners(type)?.map(([x, y]): Pair => [x * w, y * h]) ?? [[0, 0], [w, 0], [w, h], [0, h]]
  return polygon(points, type === 'rect' ? 10 : type === 'star' ? 3 : 5, hand)
}

export function linePath(points: Pair[]) {
  if (!points.length) return ''
  let d = 'M' + points[0]
  if (points.length === 1) return d + 'l.1 0'
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i], next = points[i + 1]
    d += ' Q' + x + ' ' + y + ' ' + round((x + next[0]) / 2) + ' ' + round((y + next[1]) / 2)
  }
  return d + ' L' + points.at(-1)
}

/** A filled outline that thins where the hand moved fast and tapers at both ends. */
export function inkPath(raw: Pair[], width: number) {
  const points = raw.filter((p, i) => !i || p[0] !== raw[i - 1][0] || p[1] !== raw[i - 1][1])
  const half = width / 2
  if (points.length < 2) {
    const [x, y] = points[0] ?? [0, 0]
    return 'M' + at([x - half, y]) + ' a' + half + ' ' + half + ' 0 1 0 ' + width + ' 0 a' + half + ' ' + half + ' 0 1 0 ' + -width + ' 0Z'
  }
  const smooth = points.map((p, i): Pair => !i || i === points.length - 1 ? p : [
    (points[i - 1][0] + p[0] * 2 + points[i + 1][0]) / 4, (points[i - 1][1] + p[1] * 2 + points[i + 1][1]) / 4,
  ])
  const runs = [0]
  for (let i = 1; i < smooth.length; i++) {
    runs.push(runs[i - 1] + Math.hypot(smooth[i][0] - smooth[i - 1][0], smooth[i][1] - smooth[i - 1][1]))
  }
  const total = runs.at(-1)!, taper = Math.min(width * 2.4, total / 3) || 1
  let pressure = .7
  const left: Pair[] = [], right: Pair[] = []
  smooth.forEach((p, i) => {
    const before = smooth[Math.max(0, i - 1)], after = smooth[Math.min(smooth.length - 1, i + 1)]
    const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1
    const pace = i ? runs[i] - runs[i - 1] : 0
    pressure += (1 - Math.min(1, pace / (width * 4)) * .55 - pressure) * .3
    const end = Math.min(1, runs[i] / taper, (total - runs[i]) / taper)
    const r = half * (.5 + pressure * .55) * (.35 + .65 * Math.sin(end * Math.PI / 2))
    const nx = -(after[1] - before[1]) / length * r, ny = (after[0] - before[0]) / length * r
    left.push([p[0] + nx, p[1] + ny])
    right.push([p[0] - nx, p[1] - ny])
  })
  const ring = [...left, ...right.reverse()]
  let d = 'M' + at([(ring[0][0] + ring.at(-1)![0]) / 2, (ring[0][1] + ring.at(-1)![1]) / 2])
  ring.forEach((p, i) => {
    const next = ring[(i + 1) % ring.length]
    d += ' Q' + at(p) + ' ' + at([(p[0] + next[0]) / 2, (p[1] + next[1]) / 2])
  })
  return d + 'Z'
}
