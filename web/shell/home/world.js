import { root, $, $$, frames, F, still, clamp, lerp, at, on, follow } from './core.js'
import { drawFlow, measure, redraw } from './flow.js'
import { lines, paint } from './lines.js'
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
  g = ground.getContext('2d'),
  spacer = $('.spacer'),
  flow = $('.links-flow'),
  isle = $('.isle')
/* Each begins just behind the edge of one work and ends just behind the edge of the next. */
const ROUTES = [
  [[1290, 500], [1420, 560], [1540, 470], [1690, 440]],
  [[2950, 590], [3080, 610], [3210, 460], [3350, 430]],
  [[3950, 770], [3990, 910], [4150, 1080], [4140, 1330]],
  [[3290, 1560], [3170, 1570], [3080, 1680], [2950, 1690]],
  [[1690, 1690], [1560, 1690], [1440, 1570], [1290, 1560]],
  [[1030, 1810], [1040, 1960], [1290, 2140], [1300, 2350]],
].map(points => lines(points, 15))

export const cam = { x: 660, y: 390, z: 1, r: 0 }
export let shots = [],
  canvasMode = false,
  phone = false, // stacked, narrow and free to move
  vw = innerWidth,
  vh = innerHeight,
  dpr = 1
/* Scrolling only says which scene comes next. The camera then goes there in one go, however long the trackpad keeps rolling.
   Two springs, one after the other: the speed swells and fades like a bell, and a new goal on the way never shows as a jerk. */
let goal = 0 // the scene it goes to
const lead = { x: 0, v: 0 },
  trip = { x: 0, v: 0 }, // where the camera is, in scenes
  SPRING = 13,
  jump = i => (Object.assign(lead, { x: i, v: 0 }), Object.assign(trip, { x: i, v: 0 }))
let lastDrawn = '',
  dots = null
const union = (a, b) => {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
const fit = (b, pad = 26, max = 1.25) => Math.min((vw - pad * 2) / b.w, (vh - NAV - pad * 2) / b.h, max)
const NAMES = { hero: '首页', board: '白板', doc: '文档', web: '网页', pick: '挑方案', agents: '连接 agent', close: '开一张新的' }
function buildShots() {
  shots = Object.keys(NAMES).map(id => {
    const f = F[id]
    return { id, box: f, cx: f.x + f.w / 2, cy: f.y + f.h / 2, z: fit(f, id === 'close' ? 14 : 28, 1.2) }
  })
  spacer.style.height = `${Math.round(anchor(shots.length - 1) + vh)}px`
}
const indexOf = id => shots.findIndex(s => s.id === id),
  anchor = i => Math.round(i * vh * 1.5), // where the page rests for a scene, with room to roll on both sides
  nearest = y => clamp(Math.round(y / (vh * 1.5)), 0, shots.length - 1)
function cameraAt(c) {
  const i = clamp(Math.floor(c), 0, shots.length - 1),
    a = shots[i],
    b = shots[i + 1],
    e = b ? clamp(c - i, 0, 1) : 0
  if (!e) return { x: a.cx, y: a.cy, z: a.z, r: 0, i, t: 0 }
  const mid = Math.min(a.z, b.z, Math.max(fit(union(a.box, b.box), 40), Math.min(a.z, b.z) * 0.42)),
    ctrl = 2 * Math.log(mid) - (Math.log(a.z) + Math.log(b.z)) / 2,
    z = Math.exp((1 - e) ** 2 * Math.log(a.z) + 2 * e * (1 - e) * ctrl + e * e * Math.log(b.z))
  return { x: lerp(a.cx, b.cx, e), y: lerp(a.cy, b.cy, e), z, r: Math.sin(Math.PI * e) * (b.cx >= a.cx ? -0.7 : 0.7), i, t: e }
}
const STEP = 30 // so little scrolling is enough to set off
let lastY = 0,
  from = 0, // where this stretch of scrolling began
  need = STEP,
  way = 0,
  low = Infinity, // the slowest the roll has become since the last step
  steppedAt = 0,
  movedAt = 0,
  readAt = 0,
  touchedAt = -1e4,
  wheelAt = -1e4,
  stroke = false, // the hand began anew; told by the time of the events, so a busy moment of the page is never taken for a pause
  held = false
for (const n of ['wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'keydown'])
  addEventListener(
    n,
    e => {
      touchedAt = performance.now()
      if (e.touches) held = e.touches.length > 0
      if (e.type === 'wheel') {
        if (e.timeStamp - wheelAt > 140) stroke = true
        wheelAt = e.timeStamp
      } else if (e.type === 'touchstart' || (e.type === 'keydown' && !e.repeat)) stroke = true
    },
    { passive: true, capture: true },
  )
const settlePage = i => {
  lastY = from = anchor(i)
  need = STEP
  if (Math.abs(scrollY - lastY) > 1) scrollTo({ top: lastY, behavior: 'instant' })
}
/** Goes to a scene, or with `now` is there at once. */
export function visit(id, now) {
  const i = indexOf(id)
  if (i < 0) return
  goal = i
  if (now) jump(i)
  settlePage(i)
}
/** Reads the scrolling: one stroke, one scene. What a trackpad rolls on afterwards counts for nothing, a new stroke does. */
function listen(now) {
  const y = scrollY,
    moved = y - lastY,
    speed = (Math.abs(moved) / Math.max(now - readAt, 8)) * 16
  lastY = y
  readAt = now
  if (!moved) {
    // the page goes back to the middle of its room, which nobody sees
    if (y !== anchor(goal) && !held && now - movedAt > 160 && now - touchedAt > 160) settlePage(goal)
    return
  }
  if (now - touchedAt > 700)
    goal = nearest(y) // the scroll bar
  else {
    const fresh = stroke || Math.sign(moved) !== way || (now - steppedAt > 300 && speed > low * 2.2 + 10)
    if (fresh && Math.abs(trip.x - goal) < 0.5) {
      from = y - moved
      need = STEP
      stroke = false
    }
    way = Math.sign(moved)
    if (now - steppedAt > 250) low = Math.min(low, speed)
    if (Math.abs(y - from) >= need) {
      goal = clamp(goal + Math.sign(y - from), 0, shots.length - 1)
      from = y
      need = vh * 3.2
      low = Infinity
      steppedAt = now
    }
  }
  movedAt = now
}
const sx = x => vw / 2 + (x - cam.x) * cam.z,
  sy = y => NAV + (vh - NAV) / 2 + (y - cam.y) * cam.z
function placeFrames(settled, stories, here) {
  at.zoom = cam.z
  const snap = v => (settled ? Math.round(v * dpr) / dpr : v),
    counter = cam.z < 0.72 ? 0.72 / cam.z : 1
  for (const f of frames) {
    if (f.el.hidden) continue
    const x = sx(f.x),
      y = sy(f.y),
      w = f.w * cam.z,
      h = f.h * cam.z,
      seen = x < vw + 60 && x + w > -60 && y < vh + 60 && y + h > -60,
      near = seen || Math.abs(shots.findIndex(s => s.id === f.id) - here) < 2
    if (near === f.el.hasAttribute('data-off')) f.el.toggleAttribute('data-off', !near)
    f.active = seen && Math.min(x + w, vw) - Math.max(x, 0) > vw * 0.08 && Math.min(y + h, vh) - Math.max(y, 0) > vh * 0.12
    if (!near) continue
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
function drawGround(now, resting) {
  const whole = v => Math.round(v * dpr) / dpr, // an edge between two pixels would leave a trace each time
    near = ROUTES.map(r => [r, whole(Math.max(0, sx(r.box[0]))), whole(Math.max(0, sy(r.box[1]))), whole(Math.min(vw, sx(r.box[2]))), whole(Math.min(vh, sy(r.box[3])))]).filter(([, x0, y0, x1, y1]) => x1 > x0 && y1 > y0),
    spans = resting && Math.abs(cam.r) < 0.001 ? near.map(([, x0, y0, x1, y1]) => [x0, y0, x1 - x0, y1 - y0]) : [[0, 0, vw, vh]]
  if (!spans.length) return
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.save()
  g.beginPath()
  spans.forEach(b => g.rect(...b))
  g.clip()
  spans.forEach(b => g.clearRect(...b))
  // the finer dots fade out as they crowd together, so the grid never jumps
  let step = 32
  while (step * cam.z < 22) step *= 2
  const fine = clamp((step * cam.z - 22) / 9, 0, 1)
  for (const [s, alpha] of [
    [step, fine],
    [step * 2, 1 - fine],
  ]) {
    if (alpha < 0.02) continue
    const k = (s * cam.z) / 60
    dots.setTransform(new DOMMatrix([k, 0, 0, k, sx(0) - (s * cam.z) / 2, sy(0) - (s * cam.z) / 2]))
    g.globalAlpha = alpha
    g.fillStyle = dots
    spans.forEach(b => g.fillRect(...b))
  }
  g.globalAlpha = 1
  g.translate(vw / 2, vh / 2)
  g.rotate((cam.r * Math.PI) / 180)
  g.translate(-cam.x * cam.z, NAV / 2 - cam.y * cam.z)
  g.scale(cam.z, cam.z)
  near.forEach(([r]) => paint(g, r, now / 1000, 1 / cam.z))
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
    b.onclick = () => visit(s.id)
  })
  stops = $$('button', map)
  const ways = ROUTES.map(({ centre }) => centre.map(([x, y], n) => `${n ? 'L' : 'M'}${(x * M + mo[0]).toFixed(1)} ${(y * M + mo[1]).toFixed(1)}`).join(''))
  $('.isle-lines', map).innerHTML = ways.map(d => `<path class="base" d="${d}"/>`).join('') + ways.map(d => `<path data-link pathLength="1" d="${d}"/>`).join('')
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
function drawIsle(shot, next, moving, now, resting) {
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
  if (resting) return
  const w = (vw / cam.z) * M,
    h = ((vh - NAV) / cam.z) * M,
    x = cam.x * M + mo[0] - w / 2,
    y = cam.y * M + mo[1] - h / 2,
    left = Math.max(4, x),
    top = Math.max(4, y)
  lens.style.transform = `translate(${left.toFixed(1)}px,${top.toFixed(1)}px)`
  // whole pixels: most frames then only move it
  lens.style.width = Math.round(Math.min(W - 4, x + w) - left) + 'px'
  lens.style.height = Math.round(y + h - top) + 'px'
  ring.style.strokeDashoffset = (1 - clamp(trip.x / (shots.length - 1), 0, 1)).toFixed(3)
  $$('path[data-link]', map).forEach((p, i) => (p.style.strokeDashoffset = i < next.i ? 0 : i > next.i ? 1 : 1 - next.t))
}
isle.addEventListener('pointerenter', () => (over = true))
isle.addEventListener('pointerleave', () => (over = false))
isle.addEventListener('focusin', () => (over = true))
isle.addEventListener('focusout', () => (over = false))

let groundAt = 0
/** Once a display frame. Says whether the camera is on its way, so that the canvases can hold still and leave it the machine. */
export function step(now, dt, stories) {
  listen(now)
  follow(lead, goal, dt, SPRING)
  follow(trip, lead.x, dt, SPRING)
  if (Math.abs(goal - trip.x) < 0.0004 && Math.abs(trip.v) < 0.004) jump(goal)
  const next = cameraAt(trip.x),
    moving = trip.x !== goal,
    travelling = moving && Math.abs(goal - trip.x) > 0.01
  Object.assign(cam, next)
  if (moving !== root.classList.contains('moving')) {
    on(root, moving, 'moving')
    lastDrawn = ''
  }
  const key = `${next.x.toFixed(2)},${next.y.toFixed(2)},${next.z.toFixed(4)},${next.r.toFixed(3)}`,
    still = key === lastDrawn
  if (!still) {
    lastDrawn = key
    placeFrames(!moving, stories, next.i)
  }
  at.zoom = cam.z
  // at rest only the strokes on the lines move, and those need few frames
  if (!still || now - groundAt > 32) {
    groundAt = now
    drawGround(now, still)
  }
  const shot = shots[next.i],
    after = shots[next.i + 1]
  drawIsle(next.t > 0.5 && after ? after : shot, next, travelling, now, still)
  stories.pick?.at(shots[goal].id === 'pick', travelling ? 0 : dt)
  return travelling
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
  dpr = Math.min(1.6, devicePixelRatio || 1)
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
    // a new size keeps the scene, a new visit starts where the browser put the page
    if (changed) goal = nearest(scrollY)
    jump(goal)
    settlePage(goal)
    const first = cameraAt(goal)
    Object.assign(cam, first)
    placeFrames(true, stories, first.i)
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
    visit(id)
  })
  let pointer = false
  addEventListener('pointerdown', () => (pointer = true), true)
  addEventListener('keydown', () => (pointer = false), true)
  stage.addEventListener('focusin', e => {
    if (!canvasMode || pointer) return
    const f = frames.find(f => f.el.contains(e.target))
    if (f && shots[goal].id !== f.id) visit(f.id, true)
  })
  addEventListener('hashchange', () => {
    const id = location.hash.slice(1)
    if (canvasMode && F[id]) visit(id)
  })
}
