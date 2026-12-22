import { root, $, $$, frames, F, still, clamp, lerp, COLORS, AGENTS, at, on } from './core.js'
import { drawFlow, measure, redraw } from './flow.js'
import { animate } from 'kubai-icons/runtime'
import globeIcon from 'kubai-icons/icons/globe'
import shapes from 'kubai-icons/icons/shapes'
import fileText from 'kubai-icons/icons/file-text'
import terminal from 'kubai-icons/icons/terminal'
import layers from 'kubai-icons/icons/layers'
import plug from 'kubai-icons/icons/plug'
import rocket from 'kubai-icons/icons/rocket'
const ICONS = { hero: globeIcon, board: shapes, doc: fileText, web: terminal, pick: layers, agents: plug, close: rocket }
const NAV = 64,
  stage = $('.stage'),
  world = $('.world'),
  ground = $('.ground'),
  spacer = $('.spacer'),
  flow = $('.links-flow'),
  isle = $('.isle')
const LINKS = [
  [
    'hero',
    'board',
    [
      [1326, 560],
      [1496, 560],
      [1496, 430],
      [1654, 430],
    ],
  ],
  [
    'board',
    'doc',
    [
      [2986, 560],
      [3152, 560],
      [3152, 380],
      [3314, 380],
    ],
  ],
  [
    'doc',
    'web',
    [
      [3940, 816],
      [3940, 1174],
    ],
  ],
  [
    'web',
    'pick',
    [
      [3254, 1560],
      [3120, 1560],
      [3120, 1690],
      [2986, 1690],
    ],
  ],
  [
    'pick',
    'agents',
    [
      [1654, 1690],
      [1490, 1690],
      [1490, 1560],
      [1326, 1560],
    ],
  ],
  [
    'agents',
    'close',
    [
      [660, 1966],
      [660, 2140],
      [1300, 2140],
      [1300, 2314],
    ],
  ],
]
const STRANDS = Object.keys(COLORS),
  smooth = t => t * t * (3 - 2 * t)
const paths = LINKS.map(([from, to, pts]) => ({ from, to, pts, strands: STRANDS.map((_, k) => strand(pts, (k - 2.5) * 9)) }))
function strand(pts, o) {
  // a parallel copy of the route, gathered into one point at each end
  const dir = i => {
      const [ax, ay] = pts[i],
        [bx, by] = pts[i + 1],
        l = Math.hypot(bx - ax, by - ay) || 1
      return [(bx - ax) / l, (by - ay) / l]
    },
    n = pts.length,
    out = [pts[0]],
    lead = 46,
    a0 = dir(0),
    z = dir(n - 2)
  out.push([pts[0][0] + a0[0] * lead - a0[1] * o, pts[0][1] + a0[1] * lead + a0[0] * o])
  for (let i = 1; i < n - 1; i++) {
    const a = dir(i - 1),
      b = dir(i)
    out.push([pts[i][0] - (a[1] + b[1]) * o, pts[i][1] + (a[0] + b[0]) * o])
  }
  out.push([pts[n - 1][0] - z[0] * lead - z[1] * o, pts[n - 1][1] - z[1] * lead + z[0] * o], pts[n - 1])
  const len = [0]
  for (let i = 1; i < out.length; i++) len.push(len[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]))
  return { pts: out, len, total: len.at(-1) }
}
const along = (s, d) => {
  let i = 1
  while (i < s.len.length - 1 && s.len[i] < d) i++
  const k = clamp((d - s.len[i - 1]) / (s.len[i] - s.len[i - 1] || 1), 0, 1)
  return [lerp(s.pts[i - 1][0], s.pts[i][0], k), lerp(s.pts[i - 1][1], s.pts[i][1], k)]
}

export const cam = { x: 660, y: 390, z: 1, r: 0 }
export let shots = [],
  canvasMode = false,
  phone = false, // stacked, narrow and free to move
  vw = innerWidth,
  vh = innerHeight,
  dpr = 1
let smoothScroll = scrollY,
  lastDrawn = '',
  progress = paths.map(() => 0),
  dots = null
const g = ground.getContext('2d')
const union = (a, b) => {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
const fit = (b, pad = 26, max = 1.25) => Math.min((vw - pad * 2) / b.w, (vh - NAV - pad * 2) / b.h, max)
const NAMES = { hero: '首页', board: '白板', doc: '文档', web: '网页', pick: '挑方案', agents: '连接 agent', close: '开一张新的' }
function buildShots() {
  let y = 0
  const list = [
    ['hero', 0.28, 1],
    ['board', 0.9, 0.95],
    ['doc', 0.9, 0.85],
    ['web', 1, 0.95],
    ['pick', 2.3, 0.95],
    ['agents', 0.6, 1.05],
    ['close', 0.12, 0],
  ]
  shots = list.map(([id, hold, move]) => {
    const f = F[id],
      s = { id, name: NAMES[id], box: f, start: y * vh, hold: hold * vh, move: move * vh, cx: f.x + f.w / 2, cy: f.y + f.h / 2, z: fit(f, id === 'close' ? 14 : 28, 1.2) }
    y += hold + move
    return s
  })
  spacer.style.height = `${Math.round(y * vh + vh)}px`
}
export const shotY = (id, into = 0.5) => {
  const s = shots.find(s => s.id === id)
  return s ? Math.round(s.start + s.hold * into) : 0
}
function cameraAt(sy) {
  let i = 0
  while (i < shots.length - 1 && sy >= shots[i + 1].start) i++
  const a = shots[i],
    local = sy - a.start
  if (local <= a.hold || i === shots.length - 1) {
    const p = a.hold ? clamp(local / a.hold, 0, 1) : 0
    return { x: a.cx, y: a.cy, z: a.z * (1 + (a.id === 'pick' ? 0 : 0.012 * p)), r: 0, i, t: 0, p }
  }
  const b = shots[i + 1],
    t = clamp((local - a.hold) / a.move, 0, 1),
    e = smooth(t),
    za = a.z * (a.id === 'pick' ? 1 : 1.012),
    zb = b.z,
    mid = Math.min(za, zb, Math.max(fit(union(a.box, b.box), 40), Math.min(za, zb) * 0.42))
  const ctrl = 2 * Math.log(mid) - (Math.log(za) + Math.log(zb)) / 2,
    z = Math.exp((1 - e) ** 2 * Math.log(za) + 2 * e * (1 - e) * ctrl + e * e * Math.log(zb))
  return { x: lerp(a.cx, b.cx, e), y: lerp(a.cy, b.cy, e), z, r: Math.sin(Math.PI * e) * (b.cx >= a.cx ? -0.7 : 0.7), i, t: e, p: 1 }
}
const sx = x => vw / 2 + (x - cam.x) * cam.z,
  sy = y => NAV + (vh - NAV) / 2 + (y - cam.y) * cam.z
function placeFrames(settled, stories) {
  at.zoom = cam.z
  const snap = v => (settled ? Math.round(v * dpr) / dpr : v),
    counter = cam.z < 0.72 ? 0.72 / cam.z : 1
  for (const f of frames) {
    if (f.el.hidden) continue
    const x = sx(f.x),
      y = sy(f.y),
      w = f.w * cam.z,
      h = f.h * cam.z,
      seen = x < vw + 60 && x + w > -60 && y < vh + 60 && y + h > -60
    if (seen === f.el.hasAttribute('data-off')) f.el.toggleAttribute('data-off', !seen)
    f.active = seen && Math.min(x + w, vw) - Math.max(x, 0) > vw * 0.08 && Math.min(y + h, vh) - Math.max(y, 0) > vh * 0.12
    if (!seen) continue
    f.el.style.transform = `translate3d(${snap(x)}px,${snap(y)}px,0) scale(${cam.z.toFixed(4)})`
    for (const k of Object.values(stories[f.id]?.cursors || {}))
      if (k.k !== counter) {
        k.k = counter
        k.draw()
      }
  }
  world.style.transform = Math.abs(cam.r) > 0.01 ? `rotate(${cam.r.toFixed(3)}deg)` : ''
}
function makeDots() {
  const t = document.createElement('canvas')
  t.width = t.height = 60
  const x = t.getContext('2d')
  x.fillStyle = 'rgba(18,21,26,.17)'
  x.beginPath()
  x.arc(30, 30, 1.9, 0, 7)
  x.fill()
  dots = g.createPattern(t, 'repeat')
}
function drawGround(now) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, vw, vh)
  let step = 32
  while (step * cam.z < 22) step *= 2
  const k = (step * cam.z) / 60
  dots.setTransform(new DOMMatrix([k, 0, 0, k, sx(0) - (step * cam.z) / 2, sy(0) - (step * cam.z) / 2]))
  g.fillStyle = dots
  g.fillRect(0, 0, vw, vh)
  g.save()
  g.translate(vw / 2, vh / 2)
  g.rotate((cam.r * Math.PI) / 180)
  g.translate(-vw / 2, -vh / 2)
  const lw = clamp(2.2 * cam.z, 1.3, 2.7)
  paths.forEach((link, li) => {
    const frac = progress[li]
    if (frac <= 0) return
    const xs = link.pts.map(p => sx(p[0])),
      ys = link.pts.map(p => sy(p[1]))
    if (Math.max(...xs) < -80 || Math.min(...xs) > vw + 80 || Math.max(...ys) < -80 || Math.min(...ys) > vh + 80) return
    link.strands.forEach((s, k) => {
      const who = STRANDS[k],
        p = s.pts
      g.strokeStyle = g.fillStyle = COLORS[who]
      g.lineWidth = lw
      g.lineCap = 'round'
      g.setLineDash(frac >= 1 ? [] : [s.total * cam.z * frac, 1e5])
      g.beginPath()
      g.moveTo(sx(p[0][0]), sy(p[0][1]))
      for (let i = 1; i < p.length - 1; i++) {
        const corner = i > 1 && i < p.length - 2,
          room = Math.min(s.len[i] - s.len[i - 1], s.len[i + 1] - s.len[i]) * 0.5
        g.arcTo(sx(p[i][0]), sy(p[i][1]), sx(p[i + 1][0]), sy(p[i + 1][1]), Math.min(corner ? 40 : 22, room) * cam.z)
      }
      g.lineTo(sx(p.at(-1)[0]), sy(p.at(-1)[1]))
      g.stroke()
      g.setLineDash([])
      const count = Math.max(1, Math.round(s.total / 300))
      for (let n = 0; n < count; n++) {
        const d = (now * (0.11 + k * 0.012) + (n * s.total) / count + k * 97) % s.total
        if (d > s.total * frac) continue
        const [px, py] = along(s, d),
          r = clamp(5.2 * cam.z, 2.6, 6)
        g.beginPath()
        AGENTS.has(who) ? g.roundRect(sx(px) - r, sy(py) - r, r * 2, r * 2, r * 0.35) : g.arc(sx(px), sy(py), r * 1.12, 0, 7)
        g.fill()
      }
    })
    for (const [i, p] of [link.pts[0], link.pts.at(-1)].entries()) {
      if (i && frac < 0.98) continue
      const r = clamp(10 * cam.z, 5, 12)
      g.fillStyle = '#14171c'
      g.strokeStyle = '#fff'
      g.lineWidth = 3
      g.beginPath()
      g.roundRect(sx(p[0]) - r, sy(p[1]) - r, r * 2, r * 2, r * 0.55)
      g.fill()
      g.stroke()
    }
  })
  g.restore()
}

/* The island: a pill that says where you are. It opens into a map while the camera travels, and closes again at rest. */
const map = $('.isle-map', isle),
  lens = $('.lens', isle),
  name = $('.isle-name', isle),
  ring = $('.isle-ring circle:last-child', isle),
  glyph = $('.isle-icon', isle)
let M = 1,
  mo = [0, 0],
  stops = [],
  here = '',
  closing = 0,
  naming = 0,
  icon = null,
  over = false
const W = 252,
  H = 164
function buildIsle() {
  const all = frames.filter(f => !f.el.hidden).reduce((a, f) => (a ? union(a, f) : f), null)
  M = Math.min((W - 28) / all.w, (H - 28) / all.h)
  mo = [(W - all.w * M) / 2 - all.x * M, (H - all.h * M) / 2 - all.y * M]
  $$('button', map).forEach(b => {
    const s = shots.find(s => s.id === b.dataset.stop)
    b.hidden = !s
    if (!s) return
    b.style.cssText = `left:${(s.box.x * M + mo[0]).toFixed(1)}px;top:${(s.box.y * M + mo[1]).toFixed(1)}px;width:${(s.box.w * M).toFixed(1)}px;height:${(s.box.h * M).toFixed(1)}px`
    b.onclick = () => scrollTo({ top: shotY(s.id), behavior: 'smooth' })
  })
  stops = $$('button', map)
  $('.isle-lines', map).innerHTML =
    LINKS.map(
      ([, , pts]) => `<path class="base" d="${pts.map(([x, y], n) => `${n ? 'L' : 'M'}${(x * M + mo[0]).toFixed(1)} ${(y * M + mo[1]).toFixed(1)}`).join('')}"/>`,
    ).join('') +
    LINKS.map(([a, , pts], i) =>
      ['claude', 'codex', 'xiaolin']
        .map(
          (who, k) =>
            `<path data-link="${i}" pathLength="1" stroke="${COLORS[who]}" d="${pts.map(([x, y], n) => `${n ? 'L' : 'M'}${(x * M + mo[0] + (k - 1) * 1.7).toFixed(1)} ${(y * M + mo[1] + (k - 1) * 1.7).toFixed(1)}`).join('')}"/>`,
        )
        .join(''),
    ).join('')
}
export function arrive(id) {
  // the icon of the place acts out what it is, the way the icon set intends
  if (id === here) return
  const first = !here
  here = id
  stops.forEach(b => on(b, b.dataset.stop === id))
  icon?.ctl.destroy()
  const data = ICONS[id],
    uid = 'isle' + id
  glyph.setAttribute('viewBox', data.viewBox || '0 -3 31 31')
  glyph.innerHTML = data.markup.replace(/__K__/g, uid)
  icon = { ctl: animate(glyph, data) }
  const next = document.createElement('b'),
    was = name.lastElementChild
  next.textContent = NAMES[id]
  name.append(next)
  if (was) {
    was.className = 'out'
    setTimeout(() => was.remove(), 420)
  }
  if (!first) next.className = 'in'
  isle.style.setProperty('--iw', next.offsetWidth + 68 + 'px')
  if (still) return
  if (!first) {
    glyph.classList.remove('pop')
    void glyph.getBoundingClientRect()
    glyph.classList.add('pop')
  }
  const { ctl } = icon
  setTimeout(() => ctl.hover(true), first ? 1500 : 160)
  setTimeout(() => ctl.hover(false), first ? 2700 : 1500)
}
function drawIsle(shot, next, moving, now) {
  if (shot.id !== here) naming = now + (here ? 2600 : 3200)
  arrive(shot.id)
  if (moving || over) {
    closing = now + 620
    naming = Math.max(naming, now + 2200)
  }
  const open = now < closing,
    pill = open || now < naming
  if (open !== isle.classList.contains('open')) on(isle, open, 'open')
  if (pill !== isle.classList.contains('pill')) on(isle, pill, 'pill')
  const w = (vw / cam.z) * M,
    h = ((vh - NAV) / cam.z) * M
  lens.style.transform = `translate(${(cam.x * M + mo[0] - w / 2).toFixed(1)}px,${(cam.y * M + mo[1] - h / 2).toFixed(1)}px)`
  lens.style.width = w.toFixed(1) + 'px'
  lens.style.height = h.toFixed(1) + 'px'
  const total = shots.at(-1).start || 1
  ring.style.strokeDashoffset = (1 - clamp(smoothScroll / total, 0, 1)).toFixed(3)
  $$('path[data-link]', map).forEach(p => (p.style.strokeDashoffset = 1 - progress[p.dataset.link]))
}
isle.addEventListener('pointerenter', () => (over = true))
isle.addEventListener('pointerleave', () => (over = false))
isle.addEventListener('focusin', () => (over = true))
isle.addEventListener('focusout', () => (over = false))

let movingUntil = 0
export function step(now, dt, stories) {
  const target = scrollY
  smoothScroll += (target - smoothScroll) * (1 - Math.exp(-dt / 80))
  if (Math.abs(target - smoothScroll) < 0.4) smoothScroll = target
  else movingUntil = now + 180
  const next = cameraAt(smoothScroll),
    key = `${next.x.toFixed(2)},${next.y.toFixed(2)},${next.z.toFixed(4)},${next.r.toFixed(3)}`,
    moving = now < movingUntil
  Object.assign(cam, next)
  if (moving !== root.classList.contains('moving')) {
    on(root, moving, 'moving')
    lastDrawn = ''
  }
  if (key !== lastDrawn) {
    lastDrawn = key
    placeFrames(!moving, stories)
  }
  at.zoom = cam.z
  progress = paths.map(l => {
    const from = shots.findIndex(s => s.id === l.from)
    if (from < 0) return 0
    if (from < next.i) return 1
    if (from > next.i) return l.from === 'hero' ? 0.3 : 0
    return l.from === 'hero' ? 0.3 + 0.7 * next.t : clamp(next.t * 1.35, 0, 1)
  })
  drawGround(still ? 0 : now)
  const shot = shots[next.i],
    after = shots[next.i + 1]
  drawIsle(next.t > 0.5 && after ? after : shot, next, next.t > 0 && next.t < 1 && moving, now)
  const pi = shots.findIndex(s => s.id === 'pick')
  stories.pick?.at(next.i < pi ? (next.i === pi - 1 && next.t > 0.8 ? 0 : -1) : next.i > pi || next.t ? 99 : next.p)
}

let seen = null,
  size = ''
export function layout(stories) {
  // A phone's browser bars come and go while scrolling. Only a new width is a new layout.
  const now = innerWidth + (innerWidth > 760 ? 'x' + innerHeight : '')
  if (now === size && phone) return false
  size = now
  const next = !still && innerWidth >= 1000 && innerHeight >= 560
  vw = document.documentElement.clientWidth
  vh = innerHeight
  dpr = Math.min(1.75, devicePixelRatio || 1)
  const changed = next !== canvasMode
  canvasMode = next
  phone = !next && !still && innerWidth <= 760 && innerHeight > 460
  on(root, canvasMode, 'is-canvas')
  on(root, phone, 'is-phone')
  seen?.disconnect()
  if (canvasMode) {
    for (const f of frames) f.el.style.cssText = `width:${f.w}px;height:${f.h}px`
    ground.width = Math.round(vw * dpr)
    ground.height = Math.round(vh * dpr)
    if (!dots) makeDots()
    buildShots()
    buildIsle()
    lastDrawn = ''
    smoothScroll = scrollY
    Object.assign(cam, cameraAt(smoothScroll))
    placeFrames(true, stories)
    flow.textContent = ''
  } else {
    at.zoom = 1
    spacer.style.height = '0px'
    world.style.transform = ''
    for (const f of frames) {
      f.el.style.cssText = ''
      f.el.removeAttribute('data-off')
      for (const k of Object.values(stories[f.id]?.cursors || {})) {
        k.k = 1
        k.draw()
      }
    }
    seen = new IntersectionObserver(
      list => {
        for (const e of list) frames.find(f => f.el === e.target).active = e.isIntersecting
      },
      { threshold: 0.08 },
    )
    frames.forEach(f => seen.observe(f.el))
  }
  requestAnimationFrame(() => {
    for (const s of Object.values(stories)) s?.resize?.()
    if (!canvasMode) {
      measure(phone)
      drawFlow()
    }
    if (changed || still) for (const [id, s] of Object.entries(stories)) if (still || !F[id].started) s?.pose?.()
  })
  return changed
}
new ResizeObserver(() => {
  if (!canvasMode) redraw()
}).observe(stage)
export function navigation() {
  root.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]')
    if (!a || !canvasMode) return
    const id = a.getAttribute('href').slice(1)
    if (!F[id]) return
    e.preventDefault()
    history.pushState(null, '', '#' + id)
    scrollTo({ top: shotY(id), behavior: 'smooth' })
  })
  let pointer = false
  addEventListener('pointerdown', () => (pointer = true), true)
  addEventListener('keydown', () => (pointer = false), true)
  stage.addEventListener('focusin', e => {
    if (!canvasMode || pointer) return
    const f = frames.find(f => f.el.contains(e.target))
    if (f && shots[cameraAt(scrollY).i].id !== f.id) {
      scrollTo({ top: shotY(f.id), behavior: 'instant' })
      smoothScroll = scrollY
    }
  })
  addEventListener('hashchange', () => {
    const id = location.hash.slice(1)
    if (canvasMode && F[id]) scrollTo({ top: shotY(id) })
  })
}
