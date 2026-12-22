// 头顶: every active satellite, on its real orbit, at the time shown in the corner.
import { loadGlobe, Globe, looks, placeAt } from '../../../../web/shell/home/globe.js'
import orbits from '../../../../web/shell/home/orbits.bin'
import names from './names.bin'
const $ = s => document.querySelector(s),
  $$ = s => [...document.querySelectorAll(s)],
  clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  lerp = (a, b, t) => a + (b - a) * t
const MU = 398600.4418,
  RE = 6378.137,
  still = matchMedia('(prefers-reduced-motion: reduce)').matches,
  BG = { photo: '#040506', print: '#f7f2e7', poster: '#ec4a26' }
const LABEL = { 0: '星链', 1: '其他宽带星座', 2: '导航', 3: '地球静止轨道', 4: '科研、遥感和其他', 5: '空间站和飞船' },
  SPEEDS = [1, 60, 600]
const canvas = $('canvas'),
  card = $('.card'),
  wire = $('.wire path'),
  v = { time: Date.now(), lon: 70, lat: 18, zoom: 1, lights: 1.7, cut: 0, look: 'photo' }
let G,
  list = [],
  picked = null,
  follow = false,
  speed = 60,
  hidden = new Set(),
  drag = null,
  touches = new Map(),
  idle = 0,
  opening = 0

const unpack = async b64 => new Response(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
// inkFlow puts bundled pictures straight into the script, so the name may already be an address
const asset = path => (window.inkflow?.asset && !path.startsWith('data:') ? window.inkflow.asset('/' + path) : path)
const elementsOf = i => {
  const { el, en } = G.data
  return [el[i * 4], el[i * 4 + 1], el[i * 4 + 2], el[i * 4 + 3], en[i * 4], en[i * 4 + 1]]
}
const seconds = () => (v.time - G.data.epoch) / 1000

function pick(i) {
  picked = i == null ? null : { i, el: elementsOf(i), draw: 0 }
  card.hidden = !picked
  $('.wire').toggleAttribute('hidden', !picked)
  if (!picked) {
    follow = false
    return
  }
  const [n] = picked.el,
    name = list[i],
    minutes = (Math.PI * 2) / n / 60
  card.querySelector('b').textContent = name.startsWith('CSS (TIANHE')
    ? '天宫空间站'
    : name.startsWith('ISS (ZARYA')
      ? '国际空间站'
      : name === 'HST'
        ? '哈勃望远镜'
        : name
  $('.c-kind').textContent = LABEL[G.data.kind[i]]
  $('.c-year').textContent = G.data.year[i] + 1950 + ' 年'
  $('.c-lap').textContent = minutes < 200 ? Math.round(minutes) + ' 分钟' : (minutes / 60).toFixed(1) + ' 小时'
}
function nearest(x, y) {
  // the satellite under the pointer, or none
  const o = view(),
    t = seconds(),
    { count, kind } = G.data
  let best = -1,
    far = 16 ** 2
  for (let i = 0; i < count; i++) {
    if (hidden.has(kind[i])) continue
    const q = G.project(o, placeAt(elementsOf(i), t))
    if (q.behind) continue
    const d = (q.x - x) ** 2 + (q.y - y) ** 2
    if (d < far) {
      far = d
      best = i
    }
  }
  return best < 0 ? null : best
}
function view() {
  const w = innerWidth,
    h = innerHeight,
    phone = w < 760,
    photo = v.look === 'photo',
    R = Math.min(w * (phone ? 0.46 : 0.34), h * (phone ? 0.34 : 0.41)) * v.zoom,
    L = looks[v.look]
  return {
    w,
    h,
    dpr: Math.min(2, devicePixelRatio || 1),
    time: v.time,
    look: v.look,
    bg: BG[v.look],
    stars: photo ? 1 : 0,
    lon: v.lon,
    lat: v.lat,
    dist: 6 / Math.max(1, v.zoom * 0.8),
    radius: R,
    ox: phone ? 0 : w * 0.13 * clamp(1.6 - v.zoom * 0.6, 0, 1),
    oy: phone ? -h * 0.015 : 0,
    lights: v.lights,
    cut: v.cut,
    rows: 110,
    dot: clamp(v.zoom, 0.9, 1.8) * (phone ? 0.85 : 1),
    sizes: L.sizes.map((s, i) => (hidden.has(i) ? 0 : s)),
    trail: v.look === 'poster' ? { some: true, span: 6.3, seg: 84, alpha: 0.09 } : null,
    tracks: picked ? [{ el: picked.el, color: photo ? '#ffffff' : v.look === 'print' ? '#e5472a' : '#fff1dc', width: 2.2, draw: picked.draw }] : [],
  }
}
function frame(now) {
  requestAnimationFrame(frame)
  const dt = Math.min(60, now - (frame.last || now))
  frame.last = now
  if (document.hidden) return
  if (opening < 1) {
    opening = still ? 1 : Math.min(1, opening + dt / 2600)
    const e = 1 - (1 - opening) ** 4
    v.cut = e
    v.zoom = lerp(2.4, 1, e)
    v.lon = lerp(-10, 78, e)
  }
  v.time += dt * speed
  if (!drag && !follow && opening === 1 && !still && now - idle > 2500) v.lon += dt * 0.0016
  if (picked) {
    picked.draw = Math.min(1, picked.draw + dt / 1300)
    const p = placeAt(picked.el, seconds()),
      r = Math.hypot(...p) * RE,
      a = Math.cbrt(MU / picked.el[0] ** 2)
    if (follow && !drag) {
      const g = (280.46061837 + 360.98564736629 * (v.time / 864e5 + 2440587.5 - 2451545)) % 360,
        lon = (Math.atan2(p[1], p[0]) * 180) / Math.PI - g,
        lat = (Math.asin(p[2] / Math.hypot(...p)) * 180) / Math.PI,
        d = ((((lon - v.lon + 540) % 360) + 360) % 360) - 180,
        k = 1 - Math.exp(-dt / 500)
      v.lon += d * k
      v.lat += (lat * 0.8 - v.lat) * k
    }
    const o = view(),
      q = G.project(o, p)
    card.style.transform = `translate(${clamp(q.x + 34, 12, o.w - card.offsetWidth - 12).toFixed(1)}px,${clamp(q.y - card.offsetHeight - 26, 70, o.h - 240).toFixed(1)}px)`
    card.classList.toggle('far', q.behind)
    const b = card.getBoundingClientRect()
    wire.setAttribute(
      'd',
      `M${q.x.toFixed(1)} ${q.y.toFixed(1)}L${(b.left + (b.left > q.x ? 0 : Math.min(b.width, Math.max(0, q.x - b.left)))).toFixed(1)} ${(b.top + b.height / 2).toFixed(1)}`,
    )
    $('.c-high').textContent = Math.round(r - RE).toLocaleString('en') + ' 公里'
    $('.c-fast').textContent = Math.sqrt(MU * (2 / r - 1 / a)).toFixed(2) + ' 公里'
  }
  G.draw(canvas, view())
  if (!frame.n || frame.n++ % 10 === 0) {
    frame.n ||= 1
    $('.clock b').textContent = new Date(v.time + 288e5).toISOString().slice(0, 16).replace('T', ' ')
  }
}
const down = e => {
  canvas.setPointerCapture(e.pointerId)
  touches.set(e.pointerId, [e.clientX, e.clientY])
  drag = { x: e.clientX, y: e.clientY, lon: v.lon, lat: v.lat, moved: 0, zoom: v.zoom, gap: gap() }
}
const gap = () => {
  const [a, b] = [...touches.values()]
  return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0
}
canvas.addEventListener('pointerdown', down)
canvas.addEventListener('pointermove', e => {
  if (!drag) return
  touches.set(e.pointerId, [e.clientX, e.clientY])
  if (touches.size > 1) {
    v.zoom = clamp((drag.zoom * gap()) / (drag.gap || 1), 0.3, 4)
    drag.moved = 99
    return
  }
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y
  drag.moved = Math.max(drag.moved, Math.hypot(dx, dy))
  if (drag.moved > 4) {
    follow = false
    v.lon = drag.lon - (dx * 0.24) / v.zoom
    v.lat = clamp(drag.lat + (dy * 0.2) / v.zoom, -85, 85)
  }
})
for (const n of ['pointerup', 'pointercancel'])
  canvas.addEventListener(n, e => {
    touches.delete(e.pointerId)
    if (drag && drag.moved <= 4 && n === 'pointerup') pick(nearest(e.clientX, e.clientY))
    if (!touches.size) drag = null
    idle = performance.now()
  })
canvas.addEventListener(
  'wheel',
  e => {
    e.preventDefault()
    v.zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.0014), 0.3, 4)
    idle = performance.now()
  },
  { passive: false },
)
document.addEventListener('click', e => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.kind) {
    const k = +b.dataset.kind
    hidden.has(k) ? hidden.delete(k) : hidden.add(k)
    b.setAttribute('aria-pressed', !hidden.has(k))
  } else if (b.dataset.look) {
    v.look = b.dataset.look
    document.body.dataset.look = v.look
    $$('[data-look]').forEach(x => x.tagName === 'BUTTON' && x.setAttribute('aria-pressed', x === b))
  } else if (b.dataset.speed) {
    speed = +b.dataset.speed
    if (speed === 1) v.time = Date.now()
    $$('[data-speed]').forEach(x => x.setAttribute('aria-pressed', x === b))
  } else if (b.classList.contains('go')) {
    pick(list.indexOf('CSS (TIANHE)'))
    follow = true
    v.zoom = Math.max(v.zoom, 1.25)
  } else if (b.classList.contains('close')) pick(null)
})
addEventListener('keydown', e => {
  if (e.key === 'Escape') pick(null)
})
async function start() {
  const [bytes, text] = await Promise.all([unpack(orbits), unpack(names)])
  list = new TextDecoder()
    .decode(text)
    .split('\n')
    .map(n => (n[0] === '*' ? 'STARLINK-' + n.slice(1) : n))
  G = new Globe(await loadGlobe({ orbits: bytes, day: asset('day.webp'), aux: asset('aux.webp'), direct: true }))
  document.body.classList.add('ready')
  requestAnimationFrame(frame)
}
start().catch(e => {
  document.body.classList.add('plain')
  console.info(e.message)
})
