// The stacked page: ribbons between the scenes, and on phones scenes that hold still while scrolling moves their story on.
import { root, $, $$, frames, F, still, clamp, lerp, COLORS, AGENTS, EASE, on } from './core.js'
const flow = $('.links-flow'),
  stage = $('.stage'),
  WHO = Object.keys(COLORS),
  { both, out } = EASE,
  wave = (t, n = 1) => Math.sin(Math.PI * n * t)
/* Six people and agents travel together. Each shape says how strand i of the six runs from the last scene (t = 0) to the next (t = 1). */

const SHAPES = {
  // everyone starts somewhere else and meets in one place
  meet: (i, t, { W, H, x1 }) => [lerp(W * (0.07 + 0.172 * i), x1, both(clamp((t - 0.06) / 0.88, 0, 1))), H * t],
  sweep: (i, t, { H, x0, x1 }, o = (i - 2.5) * 11) => {
    const k = wave(t) ** 0.7
    return [lerp(x0, x1, both(t)) + o * k * 0.35, H * t + o * k * (x1 < x0 ? 1 : -1)]
  },
  // a flat band that turns over on its way
  twist: (i, t, { W, H, x0, x1 }, o = (i - 2.5) * 15) => {
    const k = wave(t) ** 0.6 * Math.cos(Math.PI * 2.1 * t)
    return [lerp(x0, x1, both(t)) + wave(t) ** 2 * W * 0.3 + o * k * 0.5, H * t + o * k]
  },
  braid: (i, t, { H, x0, x1 }) => [lerp(x0, x1, both(t)) + wave(t) ** 0.8 * 52 * Math.sin(Math.PI * 2 * (t * 1.4 + i / 6)), H * t],
  // out past the edge of the screen and back
  swing: (i, t, { W, H, x0, x1 }, o = (i - 2.5) * 11) => {
    const k = wave(t) ** 0.8
    return [lerp(x0, x1, t) + wave(t) * W * 0.98 + o * k, H * (t + 0.09 * wave(t, 2) * -1) - o * k * 0.5 * Math.cos(Math.PI * t)]
  },
  part: (i, t, { W, H, x0 }) => [lerp(x0, W * (0.07 + 0.172 * i), both(clamp(t / 0.94, 0, 1))), H * t],
}
const ROUTE = { board: ['meet'], doc: ['sweep', 0.84], web: ['twist', 0.5], pick: ['braid', 0.72], agents: ['swing', 0.14], close: ['part', 0.5] }
let gaps = [],
  holds = [],
  risers = [],
  vh = innerHeight
const svg = (tag, attrs) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const k in attrs) e.setAttribute(k, attrs[k])
  return e
}
export function drawFlow() {
  flow.textContent = ''
  gaps = []
  const top = stage.getBoundingClientRect().top,
    W = stage.clientWidth,
    order = frames.filter(f => !f.el.hidden)
  flow.setAttribute('viewBox', `0 0 ${W} ${stage.scrollHeight}`)
  for (let n = 1; n < order.length; n++) {
    const { id, el } = order[n],
      before = order[n - 1].el,
      icon = $('.cap .g, h2', el).getBoundingClientRect(),
      [name, from] = ROUTE[id],
      sky = id === 'close',
      y0 = before.getBoundingClientRect().bottom - top - parseFloat(getComputedStyle(before).paddingBottom) + 12,
      y1 = (sky ? $('.sky', el).getBoundingClientRect().top + 6 : icon.top - 16) - top,
      H = y1 - y0
    if (H < 40) continue
    const side = (W - Math.min(W, 1180)) / 2,
      at = { W, H, x0: side + (W - side * 2) * from, x1: icon.left + Math.min(icon.width / 2, 21) },
      box = svg('g', { transform: `translate(0 ${y0.toFixed(1)})` }),
      strands = WHO.map((who, i) => {
        const pts = Array.from({ length: 65 }, (_, k) => SHAPES[name](i, k / 64, at)),
          len = [0]
        for (let k = 1; k < pts.length; k++) len.push(len[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]))
        let d = `M${pts[0].map(v => v.toFixed(1)).join(' ')}`
        for (let k = 1; k < pts.length - 1; k++) d += `Q${pts[k].map(v => v.toFixed(1)).join(' ')} ${pts[k].map((v, j) => ((v + pts[k + 1][j]) / 2).toFixed(1)).join(' ')}`
        const path = svg('path', { d: d + `L${pts.at(-1).map(v => v.toFixed(1)).join(' ')}`, stroke: COLORS[who], pathLength: 1 }),
          total = len.at(-1),
          dots = still ? [] : Array.from({ length: Math.max(1, Math.round(total / 260)) }, () => (AGENTS.has(who) ? svg('rect', { x: -4, y: -4, width: 8, height: 8, rx: 2.6, fill: COLORS[who] }) : svg('circle', { r: 4.4, fill: COLORS[who] })))
        if (!still) path.style.cssText = 'stroke-dasharray:1.002;stroke-dashoffset:1'
        box.append(path, ...dots)
        return { path, pts, len, total, dots, speed: 0.052 + i * 0.006, from: i * 97 }
      }),
      knot = sky ? null : svg('rect', { x: at.x1 - 6.5, y: H - 6.5, width: 13, height: 13, rx: 4.4, class: 'knot' })
    if (name !== 'meet') box.append(svg('rect', { x: at.x0 - 6.5, y: -6.5, width: 13, height: 13, rx: 4.4, class: 'knot on' }))
    if (knot) box.append(knot)
    if (still) knot?.classList.add('on')
    flow.append(box)
    gaps.push({ y0, H, strands, knot, q: -1 })
  }
}
function ribbons(now, top) {
  for (const g of gaps) {
    const y = top + g.y0
    if (y > vh + 40 || y + g.H < -40) continue
    // the tips run ahead of the thumb
    const q = Math.max(g.q, clamp((vh * 0.8 - y) / g.H, 0, 1))
    if (q !== g.q) {
      g.q = q
      g.strands.forEach(s => (s.path.style.strokeDashoffset = 1 - q))
      if (g.knot) on(g.knot, q > 0.97)
    }
    for (const s of g.strands)
      s.dots.forEach((dot, n) => {
        const d = (now * s.speed + s.from + (n * s.total) / s.dots.length) % s.total,
          seen = d < s.total * q - 4
        if (seen !== dot.seen) {
          dot.seen = seen
          dot.style.opacity = seen ? 1 : 0
        }
        if (!seen) return
        let k = s.at?.[n] ?? 1
        if (s.len[k - 1] > d) k = 1
        while (k < s.len.length - 1 && s.len[k] < d) k++
        ;(s.at ??= [])[n] = k
        const u = clamp((d - s.len[k - 1]) / (s.len[k] - s.len[k - 1] || 1), 0, 1)
        dot.setAttribute('transform', `translate(${lerp(s.pts[k - 1][0], s.pts[k][0], u).toFixed(1)} ${lerp(s.pts[k - 1][1], s.pts[k][1], u).toFixed(1)})`)
      })
  }
}
/** Measures the scenes that hold still, and those that swing up into place. */
export function measure(phone) {
  vh = innerHeight
  for (const r of risers) r.el.style.scale = r.el.style.rotate = ''
  holds = !phone
    ? []
    : [
        ['hero', F.hero.el, $('.pin', F.hero.el)],
        ['board', F.board.el, $('.pin', F.board.el)],
        ['doc', $('.hold', F.doc.el), $('.embed', F.doc.el)],
      ].map(([id, box, pin]) => ({ id, box, top: parseFloat(getComputedStyle(pin).top) || 0, room: box.offsetHeight - pin.offsetHeight, near: -1 }))
  risers = !phone
    ? []
    : [
        ['board', '.win'],
        ['doc', '.win'],
        ['web', '.ade-host'],
        ['agents', '.term'],
      ].map(([id, q], i) => {
        const el = $(q, F[id].el)
        el.style.transformOrigin = '50% 0'
        return { el, box: F[id].el, y: el.getBoundingClientRect().top - (el.closest('.pin') || F[id].el).getBoundingClientRect().top, turn: i % 2 ? -2.2 : 2.2, e: -1 }
      })
}
/** Where to scroll for a held scene to be a certain part of the way through. */
export const holdY = (id, part) => {
  const h = holds.find(h => h.id === id)
  return scrollY + h.box.getBoundingClientRect().top - h.top + h.room * part
}
/** Once a frame while the page is stacked. */
export function travel(now, dt, stories) {
  ribbons(now, stage.getBoundingClientRect().top)
  for (const h of holds) {
    const { top, bottom } = h.box.getBoundingClientRect()
    if (h.near >= 0 && (bottom < -vh || top > vh * 2)) continue
    const p = clamp((h.top - top) / h.room, 0, 1)
    // the picture follows the thumb, a breath behind it
    h.near = h.near < 0 ? p : Math.abs(p - h.near) < 0.0004 ? p : lerp(h.near, p, 1 - Math.exp(-dt / 90))
    stories[h.id].hold(h.near)
  }
  for (const r of risers) {
    const e = out(clamp((vh * 1.02 - r.box.getBoundingClientRect().top - r.y) / (vh * 0.62), 0, 1))
    if (e === r.e) continue
    r.e = e
    r.el.style.scale = e < 1 ? lerp(0.86, 1, e).toFixed(4) : ''
    r.el.style.rotate = e < 1 ? ((1 - e) * r.turn).toFixed(2) + 'deg' : ''
  }
}
let timer = 0
export const redraw = () => {
  clearTimeout(timer)
  timer = setTimeout(drawFlow, 260)
}
/* The button in the header steps aside while the same button is on the page. */
const asking = new Set()
export function header() {
  const see = new IntersectionObserver(list => {
    for (const e of list) e.isIntersecting ? asking.add(e.target) : asking.delete(e.target)
    on(root, !asking.size, 'asks')
  })
  for (const b of [$('.actions .solid'), $('.sky .btn')]) see.observe(b)
  const edge = () => on(root, scrollY > 8, 'scrolled')
  addEventListener('scroll', edge, { passive: true })
  edge()
}
