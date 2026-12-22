export const root = document.querySelector('.ink-home')
export const $ = (s, el = root) => el.querySelector(s),
  $$ = (s, el = root) => [...el.querySelectorAll(s)]
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches,
  fine = matchMedia('(hover: hover) and (pointer: fine)').matches
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  lerp = (a, b, t) => a + (b - a) * t
export const EASE = {
  person: t => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  agent: t => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2),
  out: t => 1 - (1 - t) ** 4,
  both: t => t * t * (3 - 2 * t),
  linear: t => t,
}
export const COLORS = { xiaolin: '#f2486b', ayuan: '#eda20c', you: '#14171c', claude: '#dd6b45', codex: '#0f9d76', cursor: '#7d858f' }
export const AGENTS = new Set(['claude', 'codex', 'cursor'])
export const at = { zoom: 1 } // the camera's zoom, 1 in the stacked layout

/** Time that only passes while its frame is on screen. */
export class Clock {
  jobs = new Set()
  tween(ms, ease, fn) {
    return new Promise(done => this.jobs.add({ t: 0, ms: Math.max(1, ms), ease, fn, done }))
  }
  wait(ms) {
    return this.tween(ms, EASE.linear, null)
  }
  async until(test) {
    while (!test()) await this.wait(40)
  }
  tick(dt) {
    for (const j of this.jobs) {
      j.t += dt
      const k = Math.min(1, j.t / j.ms)
      j.fn?.(j.ease(k), k)
      if (k >= 1) {
        this.jobs.delete(j)
        j.done()
      }
    }
  }
}
export const frames = $$('.frame').map(el => {
  const [x, y, w, h] = el.dataset.box.split(',').map(Number)
  return { el, id: el.dataset.frame, x, y, w, h, clock: new Clock(), active: false, started: false }
})
export const F = Object.fromEntries(frames.map(f => [f.id, f]))
export const rectIn = (el, origin) => {
  const a = el.getBoundingClientRect(),
    b = origin.getBoundingClientRect(),
    z = at.zoom
  return { x: (a.left - b.left) / z, y: (a.top - b.top) / z, w: a.width / z, h: a.height / z }
}

export class Cursor {
  constructor(el, clock) {
    this.el = el
    this.clock = clock
    this.id = el.dataset.cur
    this.agent = AGENTS.has(this.id)
    this.bubble = $('.say', el)
    this.x = this.y = -200
    this.k = 1
    this.token = 0
    this.draw()
  }
  get origin() {
    return this.el.parentElement
  }
  draw() {
    this.el.style.transform = `translate3d(${this.x.toFixed(1)}px,${this.y.toFixed(1)}px,0) scale(${this.k.toFixed(3)})`
  }
  place(x, y) {
    this.token++
    this.x = x
    this.y = y
    this.draw()
    return this
  }
  point(target, ax = 0.5, ay = 0.5, dx = 0, dy = 0) {
    if (Array.isArray(target)) return target
    const r = rectIn(target, this.origin)
    return [r.x + r.w * ax + dx, r.y + r.h * ay + dy]
  }
  move([x1, y1], ms, step) {
    const token = ++this.token,
      x0 = this.x,
      y0 = this.y,
      dist = Math.hypot(x1 - x0, y1 - y0),
      bend = (this.agent ? 0.045 : 0.17) * (x1 > x0 ? -1 : 1),
      mx = (x0 + x1) / 2 - (y1 - y0) * bend,
      my = (y0 + y1) / 2 + (x1 - x0) * bend
    return this.clock.tween(ms ?? clamp(260 + dist * (this.agent ? 0.7 : 0.95), 260, 950), this.agent ? EASE.agent : EASE.person, t => {
      if (token !== this.token) return
      const u = 1 - t
      this.x = u * u * x0 + 2 * u * t * mx + t * t * x1
      this.y = u * u * y0 + 2 * u * t * my + t * t * y1
      this.draw()
      step?.(this.x, this.y, t)
    })
  }
  to(target, ax, ay, dx, dy, ms) {
    return this.move(this.point(target, ax, ay, dx, dy), ms)
  }
  async press() {
    this.el.classList.add('press')
    const r = document.createElement('i')
    r.className = 'ripple'
    r.style.cssText = `left:${this.x}px;top:${this.y}px;--c:${COLORS[this.id]}`
    this.origin.append(r)
    setTimeout(() => r.remove(), 600)
    await this.clock.wait(140)
    this.el.classList.remove('press')
  }
  async say(text, ms = 2200) {
    this.bubble.textContent = text
    this.bubble.classList.add('on')
    await this.clock.wait(ms)
    this.bubble.classList.remove('on')
  }
  hush() {
    this.bubble.classList.remove('on')
  }
}
export const cursorsOf = f => Object.fromEntries($$('[data-cur]', f.el).map(el => [el.dataset.cur, new Cursor(el, f.clock)]))
export async function typeInto(clock, node, text, per = 60, each) {
  node.textContent = ''
  for (const ch of text) {
    node.textContent += ch
    each?.()
    await clock.wait(per * (0.6 + Math.random() * 0.8))
  }
}
export const on = (el, v = true, name = 'on') => el.classList.toggle(name, v)
export const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255)
export const mix = (a, b, t) => {
  const x = hex(a),
    y = hex(b)
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(lerp(v, y[i], t) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
