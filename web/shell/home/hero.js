import { $, $$, F, cursorsOf, clamp, lerp, EASE, on } from './core.js'
import { phone } from './world.js'
export const INK = Array(6).fill('#1b1f25'),
  PAPER = ['#e8622c', '#12a07a', '#e9a400', '#e8476a', '#2c323a', '#ff5a2e'],
  GREY = '#c9cdd2'
const T0 = Date.UTC(2026, 11, 22, 11, 25),
  MU = 398600.4418,
  RE = 6378.137
export function heldSun({ sunAt, gmst }, t) {
  const s = sunAt(T0),
    a = gmst(t) - gmst(T0),
    c = Math.cos(a),
    n = Math.sin(a)
  return [s[0] * c - s[1] * n, s[0] * n + s[1] * c, s[2]]
}

export function heroStory(G) {
  const f = F.hero,
    { el, clock } = f,
    canvas = $('.earth', el),
    cur = cursorsOf(f),
    chips = $$('.legend button', el),
    station = $('.station', el),
    wire = $('.lead path', el),
    thread = $('.thread', el),
    words = $('.quick', el),
    out = $$('output', station)
  const v = {
    time: T0,
    lon: 40,
    lat: 20,
    dist: 6.5,
    radius: 330,
    ox: 0,
    oy: 0,
    lights: 0.12,
    shadow: 0,
    glow: 0,
    colors: INK,
    cut: 0,
    dot: 0.95,
    to: { colors: PAPER, wave: 0 },
    tracks: [],
    air: 0.72,
  }
  let drift = 0.3,
    only = -1,
    track = null,
    held = null,
    p = 0, // how far a phone has scrolled through this scene
    ready = false,
    lively = 0 // until when the picture moves quickly
  const size = () => {
    v.w = canvas.offsetWidth
    v.h = canvas.offsetHeight
    const k = canvas.offsetWidth / 980
    v.radius = 330 * (window.innerWidth < 1000 ? k * 1.22 : 1)
    v.ox = window.innerWidth < 1000 ? 0 : 78
  }
  chips.forEach((b, i) => {
    const kind = +b.dataset.kind,
      set = k => {
        only = k
        v.colors = PAPER.map((c, n) => (k < 0 || n === k ? c : GREY))
        if (v.to.wave >= 1 || v.to.wave === 0) v.to = { ...v.to, colors: v.colors }
      }
    b.addEventListener('pointerenter', () => set(kind))
    b.addEventListener('pointerleave', () => set(-1))
    b.addEventListener('focus', () => set(kind))
    b.addEventListener('blur', () => set(-1))
  })
  canvas.addEventListener('pointerdown', e => {
    if (!G.globe || e.pointerType === 'touch') return
    held = { x: e.clientX, y: e.clientY, lon: v.lon, lat: v.lat }
    f.faces.act('you', 'drag', 6e5)
    canvas.setPointerCapture(e.pointerId)
    on(canvas, true, 'grab')
  })
  canvas.addEventListener('pointermove', e => {
    if (!held) return
    v.lon = held.lon - (e.clientX - held.x) * 0.26
    v.lat = clamp(held.lat + (e.clientY - held.y) * 0.2, -60, 70)
  })
  for (const n of ['pointerup', 'pointercancel'])
    canvas.addEventListener(n, () => {
      if (held) f.faces.act('you', '')
      held = null
      on(canvas, false, 'grab')
    })
  const quick = ms => (lively = Math.max(lively, performance.now() + ms))
  const spin = async (to, ms) => {
    const a = v.lon
    quick(ms)
    await clock.tween(ms, EASE.person, t => {
      if (!held) v.lon = lerp(a, to, t)
    })
  }
  function label(dt) {
    if (!track || !G.globe) return
    const p = G.globe.where(track.el, v),
      q = G.globe.project(v, p),
      r = Math.hypot(...p) * RE,
      a = Math.cbrt(MU / track.el[0] ** 2),
      ox = canvas.offsetLeft,
      oy = canvas.offsetTop,
      x = q.x + ox,
      y = q.y + oy
    on(station, q.behind, 'far')
    if (phone) {
      station.style.transform = `translate(${clamp(q.x + 12, 8, v.w - 96).toFixed(1)}px,${(q.y - 40).toFixed(1)}px)`
      return
    }
    const side = q.x > v.w / 2 + v.ox - 40 ? 1 : -1,
      tx = clamp(x + side * 64 + (side < 0 ? -150 : 0), 610, 1180),
      ty = clamp(y - 70, 20, 690)
    station._x = station._x === undefined ? tx : lerp(station._x, tx, 0.08)
    station._y = station._y === undefined ? ty : lerp(station._y, ty, 0.08)
    station.style.transform = `translate(${station._x.toFixed(1)}px,${station._y.toFixed(1)}px)`
    wire.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}L${(station._x + (station._x > x ? 0 : 150)).toFixed(1)} ${(station._y + 27).toFixed(1)}`)
    out[0].value = Math.round(r - RE)
    out[1].value = Math.sqrt(MU * (2 / r - 1 / a)).toFixed(2)
  }
  async function wave(from, to, ms = 2600) {
    v.colors = from
    v.to = { colors: to, wave: 0 }
    await clock.tween(ms, EASE.linear, t => (v.to.wave = t))
    v.colors = to
    v.to = { colors: to, wave: 0 }
  }
  async function begin() {
    on(canvas, true, 'ready')
    quick(3500)
    const { claude, codex, cursor, xiaolin, ayuan } = cur
    clock.tween(2600, EASE.out, t => {
      v.cut = t
      v.dist = lerp(2.6, 6.5, t)
      v.lat = lerp(-14, 20, t)
    })
    clock.tween(3400, EASE.out, t => (v.lon = lerp(-60, 52, t)))
    xiaolin.place(1420, 700)
    ayuan.place(1400, -60)
    codex.place(560, 860)
    claude.place(620, 860)
    cursor.place(700, -90)
    await clock.wait(1300)
    claude.move([664, 650], 1100)
    for (let round = 0; ; round++) {
      codex.move([850, 116]).then(() => codex.say('按归属上色', 2600))
      await clock.wait(900)
      const recolor = wave(INK, PAPER)
      chips.forEach((b, i) => clock.wait(300 + i * 260).then(() => on(b)))
      await clock.wait(700)
      await xiaolin.move([1150, 520])
      xiaolin.el.classList.add('press')
      const x0 = xiaolin.x
      xiaolin.move([930, 470], 1500)
      await spin(90, 1500)
      xiaolin.el.classList.remove('press')
      await recolor
      cursor.move([1006, 330]).then(() => cursor.say('打开城市灯光', 2400))
      await clock.wait(1000)
      await clock.tween(1500, EASE.both, t => (v.lights = lerp(0.12, 1.7, t)))
      await ayuan.move([1040, 440])
      await ayuan.press()
      ayuan.act('type', 1700)
      await clock.wait(1100)
      on(thread)
      on($('.q', thread))
      await clock.wait(1200)
      await claude.move([760, 610])
      claude.act('work', 3400)
      await clock.wait(700)
      on($('.a', thread))
      track = { el: G.data.notable['天宫'], color: '#ff5a2e', width: 2.6, draw: 0, alpha: 1 }
      v.tracks = [track]
      on(station)
      on($('.lead', el))
      quick(1600)
      await clock.tween(1500, EASE.both, t => (track.draw = t))
      await clock.wait(900)
      xiaolin.move([1250, 690])
      ayuan.move([1236, 150])
      claude.move([690, 700])
      codex.move([640, 60])
      await clock.wait(3600)
      on(thread, false)
      await clock.wait(8000)
      $$('p', thread).forEach(p => on(p, false))
      await clock.tween(900, EASE.both, t => {
        track.draw = 1 - t
        v.lights = lerp(1.7, 0.12, t)
      })
      on(station, false)
      on($('.lead', el), false)
      v.tracks = []
      track = null
      station._x = undefined
      chips.forEach(b => on(b, false))
      await wave(PAPER, INK, 1800)
      await clock.wait(500)
    }
  }
  /* Phones: the earth waits below the words, rises as they leave and settles in the middle. Then people and agents join in, as far as the thumb has come. */
  const spot = (x, y) => [x * v.w, y * v.h],
    was = {}
  let run = 0
  const turn = (name, now, enter, leave) => {
    if (!!was[name] === now) return
    was[name] = now
    now ? enter() : leave()
  }
  async function ask() {
    const my = ++run,
      { ayuan, claude } = cur,
      late = () => my !== run
    ayuan.move(spot(0.6, 0.3), 420).then(() => ayuan.act('type', 1300))
    on(thread)
    on($('.q', thread))
    await clock.wait(700)
    if (late()) return
    claude.move(spot(0.08, 0.6), 520).then(() => claude.act('work', 2600))
    on($('.a', thread))
    track = { el: G.data.notable['天宫'], color: '#ff5a2e', width: 2.4, draw: 0, alpha: 1 }
    v.tracks = [track]
    on(station)
    const from = v.lights
    quick(1200)
    await clock.tween(1100, EASE.both, t => {
      if (late()) return
      track.draw = t
      v.lights = lerp(from, 1.7, t)
    })
  }
  function drop() {
    const my = ++run,
      from = v.lights
    v.tracks = []
    track = null
    on(station, false)
    on(thread, false)
    clock.wait(200).then(() => my === run && $$('p', thread).forEach(p => on(p, false)))
    clock.tween(500, EASE.both, t => my === run && (v.lights = lerp(from, 0.12, t)))
    cur.ayuan.move(spot(1.2, 0.2))
    cur.claude.move(spot(-0.5, 0.8))
  }
  function follow() {
    const { codex, xiaolin } = cur,
      e = EASE.both(clamp(p / 0.46, 0, 1)),
      big = v.w * 0.72,
      top = words.offsetTop + words.offsetHeight + 62,
      paint = clamp((p - 0.4) / 0.22, 0, 1)
    v.radius = lerp(big, Math.min(v.w * 0.385, v.h * 0.25), e)
    v.ox = 0
    v.oy = v.h / 2 - lerp(top + big, v.h * 0.43, e)
    // no satellites between the words
    v.clip = Math.max(0, words.offsetTop + words.offsetHeight + 4 - p * (el.offsetHeight - v.h))
    v.lat = lerp(-20, 20, e)
    v.dist = lerp(3.4, 6.5, e)
    v.colors = INK
    v.to = { colors: only < 0 ? PAPER : PAPER.map((c, n) => (n === only ? c : GREY)), wave: paint }
    chips.forEach((b, i) => on(b, paint > 0.1 + i * 0.17 && p < 0.7))
    turn('paint', p > 0.36, () => codex.move(spot(0.06, 0.15)).then(() => codex.say('按归属上色', 2200)), () => codex.move(spot(-0.5, 0.2)))
    turn('look', p > 0.5, () => xiaolin.move(spot(0.72, 0.54), 900), () => xiaolin.move(spot(1.2, 0.7)))
    turn('ask', p > 0.7, ask, drop)
  }
  function small() {
    const { claude, codex, cursor, xiaolin, ayuan } = cur
    on(canvas, true, 'ready')
    quick(3700)
    for (const [c, x, y] of [
      [codex, -0.5, 0.2],
      [xiaolin, 1.2, 0.7],
      [ayuan, 1.2, 0.2],
      [claude, -0.5, 0.8],
      [cursor, 0.6, -0.4],
    ])
      c.place(...spot(x, y))
    clock.tween(2600, EASE.out, t => (v.cut = t))
    clock.tween(3600, EASE.out, t => (v.lon = lerp(-40, 44, t)))
    ready = true
  }
  return {
    cursors: cur,
    lively: () => !!held || performance.now() < lively,
    hold: x => (p = x),
    pose() {
      chips.forEach(b => on(b))
      v.cut = 1
      v.lon = 104
      v.lights = 1.6
      v.colors = PAPER
      v.to = { colors: PAPER, wave: 0 }
      for (const [k, x, y] of [
        ['codex', 850, 100],
        ['xiaolin', 1180, 640],
        ['ayuan', 1236, 150],
        ['claude', 690, 640],
        ['cursor', 1006, 330],
      ])
        cur[k].place(x, y)
      on(canvas, true, 'ready')
    },
    go: () => (phone ? small() : begin()),
    resize: size,
    render(dt, density) {
      if (!v.w) size()
      v.dpr = density
      v.time += dt * 60
      v.sun = heldSun(G.lib, v.time)
      if (!held) v.lon += (drift * dt) / 1000
      if (phone && ready) follow()
      G.globe.draw(canvas, v)
      label(dt)
    },
  }
}
