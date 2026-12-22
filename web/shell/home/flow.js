// The stacked page: lines between the scenes, and on phones scenes that hold still while scrolling moves their story on.
import { root, $, frames, F, still, clamp, lerp, EASE, on, follow } from './core.js'
import { lines, stroke, INK, RUN } from './lines.js'
const flow = $('.links-flow'),
  stage = $('.stage'),
  { out } = EASE
// where the lines leave the last scene, as a part of the page's width
const LEAVE = { board: 0.5, doc: 0.8, web: 0.5, pick: 0.72, agents: 0.3, close: 0.5 }
/** Where the dots of the document go from one order to the next. */
export const SORTING = [
  [0.06, 0.28],
  [0.36, 0.58],
  [0.72, 0.94],
]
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
      sky = id === 'close',
      y0 = before.getBoundingClientRect().bottom - top - parseFloat(getComputedStyle(before).paddingBottom) + 12,
      y1 = (sky ? $('.sky', el).getBoundingClientRect().top + 6 : icon.top - 12) - top,
      H = y1 - y0
    if (H < 40) continue
    const side = (W - Math.min(W, 1180)) / 2,
      x0 = side + (W - side * 2) * LEAVE[id],
      x1 = sky ? W / 2 : icon.left + Math.min(icon.width / 2, 21),
      box = svg('g', { transform: `translate(0 ${y0.toFixed(1)})` }),
      { all } = lines([[x0, 0], [lerp(x0, x1, 0.12), H * 0.34], [lerp(x0, x1, 0.88), H * 0.66], [x1, H]], Math.min(13, H / 14))
    for (const [i, l] of all.entries()) {
      l.path = svg('path', { d: l.d, pathLength: 1, class: 'way' })
      l.run = svg('path', { d: l.d, stroke: INK[i], 'stroke-dasharray': `${RUN} 99999`, opacity: 0 })
      if (still) l.path.style.strokeDashoffset = 0
      box.append(l.path)
    }
    box.append(...all.map(l => l.run))
    flow.append(box)
    gaps.push({ y0, H, all, q: -1, x: 0, v: 0 })
  }
}
function drawLines(now, dt, top) {
  for (const g of gaps) {
    const y = top + g.y0
    if (y > vh + 40 || y + g.H < -40) continue
    // the tips run ahead of the thumb
    g.goal = Math.max(g.goal || 0, clamp((vh * 0.8 - y) / g.H, 0, 1))
    follow(g, g.goal, dt, 11)
    const q = g.goal - g.x < 0.002 ? g.goal : clamp(g.x, 0, 1)
    for (const l of g.all) {
      if (q !== g.q) l.path.style.strokeDashoffset = 1 - q
      const s = stroke(l, now / 1000),
        shown = s && s.at + RUN < l.total * q ? s.alpha : 0
      if (shown !== l.shown) l.run.setAttribute('opacity', (l.shown = shown))
      if (shown) l.run.setAttribute('stroke-dashoffset', (-s.at).toFixed(1))
    }
    g.q = q
  }
}
/** Measures the scenes that hold still, and those that swing up into place. */
export function measure(phone) {
  vh = innerHeight
  for (const r of risers) r.el.style.scale = r.el.style.rotate = ''
  holds = !phone
    ? []
    : [
        // each with the stretches of the scroll in which its picture is changing
        ['hero', F.hero.el, $('.pin', F.hero.el), [[0.46, 0.62]]],
        ['board', F.board.el, $('.pin', F.board.el), [[0.2, 0.76]]],
        ['doc', $('.hold', F.doc.el), $('.embed', F.doc.el), SORTING],
      ].map(([id, box, pin, moves]) => ({ id, box, moves, top: parseFloat(getComputedStyle(pin).top) || 0, room: box.offsetHeight - pin.offsetHeight, near: -1 }))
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
let lastY = -1,
  movedAt = 0,
  heading = 1
/** A picture left halfway finishes its change, in the direction of the last scroll. The page itself stays where the thumb put it. */
function goalOf(h, p, now) {
  const { lock } = h
  if (lock && (lock.way !== heading || (lock.way > 0 ? p >= lock.to : p <= lock.to))) h.lock = null
  if (h.lock) return h.lock.to
  const move = now - movedAt > 130 && h.moves.find(([a, z]) => p > a && p < z)
  if (!move) return p
  const [a, z] = move,
    part = (p - a) / (z - a),
    on = heading > 0 ? part > 0.16 : part > 0.84
  h.lock = { to: on ? z : a, way: on ? 1 : -1 }
  return h.lock.way === heading ? h.lock.to : p
}
/** Once a frame while the page is stacked. */
export function travel(now, dt, stories) {
  let lively = '' // the scene that is moving under the thumb
  if (scrollY !== lastY) {
    heading = scrollY > lastY ? 1 : -1
    lastY = scrollY
    movedAt = now
  }
  drawLines(now, dt, stage.getBoundingClientRect().top)
  for (const h of holds) {
    const { top, bottom } = h.box.getBoundingClientRect()
    if (h.near >= 0 && (bottom < -vh || top > vh * 2)) continue
    const p = clamp((h.top - top) / h.room, 0, 1)
    // the picture follows the thumb, a breath behind it
    const s = (h.ease ||= { x: p, v: 0 }),
      goal = goalOf(h, p, now)
    follow(s, goal, dt, h.lock ? 7 : 17)
    if (Math.abs(goal - s.x) < 0.0004 && Math.abs(s.v) < 0.003) Object.assign(s, { x: goal, v: 0 })
    if (s.x === h.near) continue
    h.near = s.x
    lively = h.id
    stories[h.id].hold(clamp(s.x, 0, 1))
  }
  for (const r of risers) {
    const e = out(clamp((vh * 1.02 - r.box.getBoundingClientRect().top - r.y) / (vh * 0.62), 0, 1))
    if (e === r.e) continue
    r.e = e
    r.el.style.scale = e < 1 ? lerp(0.86, 1, e).toFixed(4) : ''
    r.el.style.rotate = e < 1 ? ((1 - e) * r.turn).toFixed(2) + 'deg' : ''
  }
  return lively
}
let timer = 0
export const redraw = () => {
  clearTimeout(timer)
  timer = setTimeout(drawFlow, 260)
}
export function header() {
  const edge = () => on(root, scrollY > 8, 'scrolled')
  addEventListener('scroll', edge, { passive: true })
  edge()
}
