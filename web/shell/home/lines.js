// Thin lines from one scene to the next, one for each person and agent. They leave a work as one, part, and are one again where the next begins.
import { COLORS, clamp } from './core.js'
export const INK = Object.values(COLORS)
export const RUN = 38 // the length of the stroke that travels along a line
const STEPS = 48

/** Six lines through the given points, `apart` from each other halfway. */
export function lines(points, apart) {
  const n = points.length - 1,
    q = i => points[clamp(i, 0, n)],
    centre = Array.from({ length: STEPS + 1 }, (_, s) => {
      const i = Math.min(n - 1, Math.floor((s / STEPS) * n)),
        k = (s / STEPS) * n - i,
        [a, b, c, d] = [q(i - 1), q(i), q(i + 1), q(i + 2)]
      return [0, 1].map(j => 0.5 * (2 * b[j] + (c[j] - a[j]) * k + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * k * k + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * k * k * k))
    }),
    room = apart * 2.6 + 8,
    xs = centre.map(p => p[0]),
    ys = centre.map(p => p[1])
  return {
    centre,
    box: [Math.min(...xs) - room, Math.min(...ys) - room, Math.max(...xs) + room, Math.max(...ys) + room],
    all: INK.map((_, i) => {
      const pts = centre.map(([x, y], s) => {
        const a = centre[Math.max(0, s - 1)],
          b = centre[Math.min(STEPS, s + 1)],
          l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
          o = (i - 2.5) * apart * Math.sin((Math.PI * s) / STEPS) ** 1.6
        return [x - ((b[1] - a[1]) / l) * o, y + ((b[0] - a[0]) / l) * o]
      })
      let d = `M${pts[0].map(v => v.toFixed(1)).join(' ')}`,
        total = 0
      for (let s = 1; s <= STEPS; s++) {
        total += Math.hypot(pts[s][0] - pts[s - 1][0], pts[s][1] - pts[s - 1][1])
        d += s < STEPS ? `Q${[...pts[s], ...pts[s].map((v, j) => (v + pts[s + 1][j]) / 2)].map(v => v.toFixed(1)).join(' ')}` : `L${pts[s].map(v => v.toFixed(1)).join(' ')}`
      }
      // each at its own pace, with a long pause between two strokes
      return { d, total, pace: 104 + ((i * 37) % 60), from: i * 431, round: total + 620 + ((i * 53) % 7) * 90 }
    }),
  }
}
/** Where the travelling stroke of a line is, and how strongly it shows. Null while the line rests. */
export function stroke(l, time) {
  const at = ((time * l.pace + l.from) % l.round) - RUN
  return at > l.total ? null : { at, alpha: clamp(Math.min((at + RUN) / 70, (l.total - at) / 70), 0, 1) }
}
/** Paints them into a canvas whose units are those of the points. `px` is the size of one pixel. */
export function paint(g, { all }, time, px) {
  g.lineCap = 'round'
  g.lineWidth = px
  g.strokeStyle = 'rgb(18 21 26 / 0.15)'
  for (const l of all) g.stroke((l.path ??= new Path2D(l.d)))
  all.forEach((l, i) => {
    const s = stroke(l, time)
    if (!s) return
    g.strokeStyle = INK[i]
    // three of them, one shorter than the other, make a tail that thins out
    for (const part of [1, 0.6, 0.25]) {
      g.globalAlpha = s.alpha * (1.12 - part * 0.86)
      g.lineWidth = (2.3 - part * 1) * px
      g.setLineDash([RUN * part, 1e5])
      g.lineDashOffset = -s.at - RUN * (1 - part)
      g.stroke(l.path)
    }
  })
  g.setLineDash([])
  g.globalAlpha = 1
}
