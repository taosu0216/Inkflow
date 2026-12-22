import { $, $$, F, cursorsOf, clamp, lerp, EASE, on, typeInto } from './core.js'
import { looks } from './globe.js'
import { canvasMode, phone } from './world.js'
const BG = { photo: '#050607', print: '#f7f2e7', poster: '#ec4a26' },
  IDS = ['photo', 'print', 'poster']
/** Three live drafts of the same request. People vote, one grows, a comment changes it, it ships. The steps play by themselves. */
export function pickStory(G) {
  const f = F.pick,
    { el, clock } = f,
    cards = $$('.poster', el),
    row = $('.posters', el),
    cur = cursorsOf(f),
    steps = $$('.steps button', el),
    said = $('.said .t', el),
    full = said.textContent,
    thread = $('.pick-thread', el),
    ship = $('.ship', el),
    tag = $('.p-tag', el),
    W = 1320,
    H = 566,
    GAP = 20,
    SIDE = (W - GAP * 2) / 3,
    state = { grow: 0, lights: 0.5, track: 0, appear: [1, 1, 1] }
  const views = IDS.map((look, i) => ({ look, time: Date.UTC(2026, 11, 22, 11, 25), drift: 0, base: [92, 92, 74][i] }))
  let tick = 0,
    step = -2,
    run = 0,
    shown = 0, // how long this step has been on screen
    posed = false, // it shows its end until the first visit
    led = false // somebody chose a step: it stays
  const LAST = [400, 2200, 4400, 4600]
  function place() {
    if (!canvasMode) {
      cards.forEach(c => {
        const cv = $('.face canvas', c)
        c.style.cssText = cv.style.width = ''
        cv.full = 0
      })
      return
    }
    const g = state.grow,
      side = lerp((W - GAP * 2) / 3, 196, g),
      big = W - GAP * 2 - side * 2,
      ws = [big, side, side]
    let x = 0
    cards.forEach((c, i) => {
      c.style.width = ws[i].toFixed(1) + 'px'
      c.style.translate = x.toFixed(1) + 'px 0'
      c.style.setProperty('--g', g.toFixed(3))
      x += ws[i] + GAP
    })
  }
  let lively = 0
  const tween = (key, to, ms, ease = EASE.agent) => {
    const a = state[key]
    lively = Math.max(lively, performance.now() + ms + 60)
    return clock.tween(ms, ease, t => {
      state[key] = lerp(a, to, t)
      if (key === 'grow') place()
    })
  }
  async function play(n, my) {
    const live = () => my === run,
      { claude, codex, cursor, xiaolin, ayuan, you } = cur
    steps.forEach((b, i) => {
      on(b, i === n)
      b.setAttribute('aria-current', i === n ? 'step' : 'false')
    })
    el.dataset.step = n
    if (n === 0) {
      on(thread, false)
      on(ship, false)
      cards.forEach(c => {
        on(c, false, 'voted')
        on(c, false, 'ready')
      })
      tween('grow', 0, 500)
      state.track = 0
      state.lights = 0.5
      you.move([380, 60])
      claude.place(-80, 620)
      codex.place(660, 900)
      cursor.place(1400, 500)
      xiaolin.place(1420, 200)
      ayuan.place(-60, 100)
      await typeInto(clock, said, full, 12)
      return
    }
    said.textContent = full
    if (n === 1) {
      on(thread, false)
      on(ship, false)
      tween('grow', 0, 700)
      cards.forEach(c => on(c, false, 'voted'))
      ;[
        [claude, 0],
        [codex, 1],
        [cursor, 2],
      ].forEach(([c, i]) => {
        const b = cards[i]
        clock.wait(i * 90).then(async () => {
          if (!live()) return
          // the picture comes down with the cursor
          on(b, true, 'ready')
          await c.move([b.offsetLeft + i * 446 + 300, 520], 520)
          if (!live()) return
          c.move([i * 446 + 366, 640], 1100)
        })
      })
      you.move([1240, 70])
      return
    }
    cards.forEach(c => on(c, true, 'ready'))
    if (n === 2) {
      on(thread, false)
      on(ship, false)
      tween('grow', 0, 700)
      xiaolin.move([372, 712]).then(async () => {
        if (!live()) return
        await xiaolin.press()
        on(cards[0], true, 'voted')
        cards[0].dataset.votes = 1
      })
      ayuan.move([800, 640]).then(async () => {
        if (!live()) return
        ayuan.say('这个也好看', 1500)
        await clock.wait(1300)
        if (!live()) return
        await ayuan.move([392, 712])
        await ayuan.press()
        cards[0].dataset.votes = 2
        ayuan.move([446, 610])
        xiaolin.move([170, 590])
      })
      codex.move([800, 600])
      cursor.move([1240, 590])
      return
    }
    on(cards[0], true, 'voted')
    cards[0].dataset.votes = 2
    if (n === 3) {
      on(ship, false)
      codex.move([1000, 610])
      cursor.move([1236, 600])
      await tween('grow', 1, 900)
      if (!live()) return
      await ayuan.move([700, 330])
      await ayuan.press()
      if (!live()) return
      on(thread)
      on($('.q', thread))
      await clock.wait(900)
      if (!live()) return
      claude.move([610, 560])
      on($('.a', thread))
      tween('lights', 1.9, 1300, EASE.both)
      await tween('track', 1, 1500, EASE.both)
      return
    }
    state.grow = 1
    place()
    state.track = 1
    state.lights = 1.9
    on(thread)
    $$('p', thread).forEach(p => on(p))
    await you.to($('.publish', ship), 0.7, 0.6)
    await you.press()
    on(ship)
  }
  const go = n => {
    if (n === step) return
    step = n
    shown = 0
    const my = ++run
    clock.jobs.clear()
    play(Math.max(0, n), my)
  }
  steps.forEach((b, i) =>
    b.addEventListener('click', () => {
      led = true
      go(i)
    }),
  )
  return {
    cursors: cur,
    lively: () => performance.now() < lively,
    resize: place,
    async start() {
      if (canvasMode) return
      if (!phone) return this.pose()
      // three drafts are dealt out, one is chosen, and it changes on the spot
      const [q, a] = $$('p', thread)
      step = 4
      cards.forEach((c, i) => {
        on(c, true, 'ready')
        c.animate([{ translate: `${-i * 88}% ${i * 14}px`, rotate: `${i * 5}deg` }, { translate: '0 0', rotate: '0deg' }], { duration: 900, delay: 180, fill: 'backwards', easing: 'cubic-bezier(.22,1.2,.36,1)' })
      })
      said.textContent = full
      await clock.wait(1900)
      on(cards[0], true, 'voted')
      cards[0].dataset.votes = 1
      await clock.wait(700)
      cards[0].dataset.votes = 2
      await clock.wait(500)
      on(thread)
      on(q)
      await clock.wait(1300)
      on(a)
      tween('lights', 1.9, 1300, EASE.both)
      tween('track', 1, 1500, EASE.both)
    },
    at(here, dt) {
      if (!here) return (led = false)
      if (step < 0 || posed) {
        posed = false
        state.grow = 0
        place()
        return go(0)
      }
      if (!led && step < 4 && (shown += dt) > LAST[step]) go(step + 1)
    },
    pose() {
      step = 4
      posed = true
      state.grow = canvasMode ? 1 : 0
      state.track = 1
      state.lights = 1.9
      place()
      steps.forEach((b, i) => on(b, i === 4))
      el.dataset.step = 4
      cards.forEach(c => on(c, true, 'ready'))
      on(cards[0], true, 'voted')
      on(thread)
      $$('p', thread).forEach(p => on(p))
      on(ship)
      for (const [k, x, y] of [
        ['claude', 610, 640],
        ['codex', 1000, 610],
        ['cursor', 1236, 600],
        ['xiaolin', 300, 700],
        ['ayuan', 700, 330],
        ['you', 1100, 790],
      ])
        cur[k].place(x, y)
    },
    render(dt, density) {
      const growing = this.lively()
      tick++
      cards.forEach((c, i) => {
        const v = views[i],
          cv = $('.face canvas', c),
          w = c.offsetWidth,
          h = cv.offsetHeight,
          // while the cards change size their pictures keep the largest one: a new canvas every frame would stop the page
          full = canvasMode && growing ? (i ? SIDE : W - GAP * 2 - 392) : w
        if (!w || w < 40) return
        // drifting slowly, each needs only every other turn
        v.owed = (v.owed || 0) + dt
        if (dt && !growing && (tick + (i ? 1 : 0)) % 2) return
        const spent = v.owed
        v.owed = 0
        if (canvasMode && cv.full !== full) cv.style.width = (cv.full = full) + 'px'
        if (!canvasMode) {
          // in the row on a phone, a draft that is off screen can rest
          const { left, right } = c.getBoundingClientRect()
          if (right < 0 || left > innerWidth) return
        }
        v.time += spent * 60
        v.drift += spent * 0.0014
        const photo = i === 0,
          g = canvasMode ? state.grow : 0
        const o = {
          w,
          h,
          dpr: density,
          time: v.time,
          sun: G.sun(v.time),
          look: v.look,
          bg: BG[v.look],
          lon: v.base + v.drift,
          lat: 20,
          dist: 6,
          radius: Math.min(w, 424) * 0.44,
          dot: 0.95,
        }
        if (photo)
          Object.assign(o, {
            dist: lerp(2.6, 2.3, g),
            radius: lerp(Math.min(w, 424) * 0.86, 590, g),
            ox: lerp(0, 40, g),
            oy: lerp(-h * 0.5, -h * 0.72, g),
            lat: lerp(10, 14, g),
            lon: lerp(o.lon, o.lon - 8, g),
            lights: state.lights,
            stars: 0.8,
            dot: 0.8,
            tilt: 0,
            tracks: state.track > 0 ? [{ el: G.data.notable['天宫'], color: '#ffffff', width: 2.2, draw: state.track }] : [],
          })
        if (i === 1)
          Object.assign(
            o,
            canvasMode
              ? { radius: lerp(196, 150, g), ox: lerp(w * 0.13, 0, g), oy: lerp(26, -20, g), rows: 88 }
              : { radius: w * 0.4, ox: w * 0.14, oy: h * 0.07, rows: 70 },
          )
        if (i === 2) Object.assign(o, { radius: Math.min(h * 0.35, 190), oy: lerp(-10, 0, g), trail: { some: true, span: 6.3, seg: 72, alpha: 0.085 } })
        // the visible part of a larger picture is its left
        Object.assign(o, { w: full, ox: (o.ox || 0) + (w - full) / 2 })
        G.globe.draw(cv, o)
        if (photo) {
          const q = G.globe.project(o, G.globe.where(G.data.notable['天宫'], o))
          tag.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`
          tag.style.opacity = state.track * (q.behind || q.x < 20 || q.x > w - 70 || q.y < 20 ? 0 : 1)
        }
      })
    },
  }
}
