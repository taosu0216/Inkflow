import { $, $$, F, cursorsOf, clamp, lerp, EASE, on, still, at } from './core.js'
import { canvasMode, phone } from './world.js'
/** Sketches and loose notes become today's plan. */
export function boardStory() {
  const f = F.board,
    { el, clock } = f,
    surf = $('.surface', el),
    cur = cursorsOf(f),
    strokes = $$('.sk', el),
    words = $$('.hand', el),
    notes = $$('.note', el),
    tasks = $$('.task', el),
    lanes = $$('.lane', el),
    brush = $('.brush', el),
    arrows = $$('.arw', el),
    axis = $('.axis', el),
    plan = $('.plan', el)
  const box = e => ({ x: e.offsetLeft + (e._dx || 0), y: e.offsetTop + (e._dy || 0), w: e.offsetWidth, h: e.offsetHeight }),
    byId = id => $('#' + id, el)
  function link() {
    // arrows stay attached to what they connect
    for (const g of arrows) {
      const [a, b] = g.dataset.join.split('>').map(id => box(byId(id))),
        down = b.y > a.y + a.h - 10,
        x0 = down && b.x < a.x + a.w + 26 ? a.x + a.w * 0.62 : a.x + a.w,
        y0 = down && b.x < a.x + a.w + 26 ? a.y + a.h : a.y + a.h / 2,
        x1 = b.x + b.w * (down ? +g.dataset.to || 0.3 : 0),
        y1 = down ? b.y - 3 : b.y + b.h / 2,
        mx = x1,
        my = down ? y0 : (y0 + y1) / 2
      const [p, h] = $$('path', g)
      p.setAttribute('d', `M${x0} ${y0}Q${mx} ${my} ${x1} ${y1}`)
      const an = Math.atan2(y1 - my || 0.001, x1 - mx || (down ? 0 : 0.001)),
        s = 9
      h.setAttribute('d', `M${x1 - s * Math.cos(an - 0.5)} ${y1 - s * Math.sin(an - 0.5)}L${x1} ${y1}L${x1 - s * Math.cos(an + 0.5)} ${y1 - s * Math.sin(an + 0.5)}`)
    }
  }
  /* Narrow screens have their own places for everything: the sketch fills one screen, the plan the next. */
  const FAR = 450,
    BOARD = [390, 470],
    narrow = () => !canvasMode && innerWidth <= 760
  let half = 0,
    p = 1
  const view = to => {
    half = to
    const win = surf.parentElement
    if (canvasMode) {
      surf.style.cssText = win.style.height = ''
      return
    }
    const w = win.clientWidth
    let k = w / 1320,
      x = 0
    if (narrow()) {
      if (!phone) win.style.height = Math.round((w / BOARD[0]) * BOARD[1]) + 'px'
      k = Math.min(w / BOARD[0], win.clientHeight / BOARD[1])
      x = (w - BOARD[0] * k) / 2 - to * FAR * k
    } else win.style.height = Math.round(680 * k + 40) + 'px'
    surf.style.scale = k
    surf.style.translate = `${x}px ${narrow() ? Math.max(0, (win.clientHeight - BOARD[1] * k) / 2) : 0}px`
  }
  const scale = () => (canvasMode ? at.zoom : parseFloat(surf.style.scale) || 1)
  const shift = (e, x, y) => {
    e._dx = x
    e._dy = y
    e.style.translate = `${x}px ${y}px`
    link()
  }
  surf.addEventListener('pointerdown', e => {
    const t = e.target.closest('.note,.task')
    if (!t || e.button) return
    e.preventDefault()
    const x = e.clientX,
      y = e.clientY,
      a = t._dx || 0,
      b = t._dy || 0
    t.setPointerCapture(e.pointerId)
    on(t, true, 'held')
    const go = m => shift(t, a + (m.clientX - x) / scale(), b + (m.clientY - y) / scale()),
      end = () => {
        on(t, false, 'held')
        t.removeEventListener('pointermove', go)
        t.removeEventListener('pointerup', end)
        t.removeEventListener('pointercancel', end)
      }
    t.addEventListener('pointermove', go)
    t.addEventListener('pointerup', end)
    t.addEventListener('pointercancel', end)
  })
  const all = [...words, ...notes, ...tasks, ...lanes, ...arrows, axis, plan]
  function clear() {
    all.forEach(e => on(e, false))
    strokes.forEach(p => {
      on(p, false)
      p.style.strokeDashoffset = p.classList.contains('stamp') ? 0 : 1
    })
    ;[...notes, ...tasks].forEach(e => {
      e._dx = e._dy = 0
      e.style.translate = ''
    })
  }
  function full() {
    all.forEach(e => on(e))
    strokes.forEach(p => {
      on(p)
      p.style.strokeDashoffset = 0
    })
    link()
  }
  const draw = (p, c, ms) => {
    const len = p.getTotalLength()
    on(p)
    return clock.tween(ms, EASE.both, t => {
      p.style.strokeDashoffset = 1 - t
      if (c) {
        const q = p.getPointAtLength(len * t)
        narrow() ? c.place(q.x * 0.72 - 28, q.y * 0.72 - 42) : c.place(q.x, q.y)
      }
    })
  }
  const stick = async (c, i) => {
    const n = notes[i],
      b = box(n)
    await c.move([b.x + b.w * 0.7, b.y + b.h * 0.72], 520)
    on(n)
    await clock.wait(220)
  }
  async function fly(n, t) {
    const a = box(n),
      b = box(t),
      g = n.cloneNode(true)
    g.removeAttribute('id')
    g.classList.add('fly')
    surf.append(g)
    on(t, false)
    await clock.tween(980, EASE.agent, k => {
      const lift = Math.sin(Math.PI * k) * -46
      g.style.translate = `${lerp(0, b.x + b.w / 2 - a.x - a.w / 2, k)}px ${lerp(0, b.y + b.h / 2 - a.y - a.h / 2, k) + lift}px`
      g.style.scale = `${lerp(1, b.w / a.w, k)} ${lerp(1, b.h / a.h, k)}`
      g.style.opacity = k > 0.82 ? (1 - k) / 0.18 : 1
      if (k > 0.82) on(t)
    })
    g.remove()
  }
  async function run() {
    const { xiaolin, ayuan, you, claude } = cur
    const [globe, land1, land2, o1, o2, s1, s2, line] = strokes
    for (;;) {
      clear()
      view(0)
      link()
      xiaolin.place(180, 60)
      ayuan.place(640, 640)
      you.place(660, 60)
      claude.place(1360, 300)
      const pen = (async () => {
        xiaolin.act('draw', 6e5)
        on(words[0])
        await clock.wait(300)
        await draw(line, xiaolin, 420)
        await draw(globe, xiaolin, 900)
        draw(land1, null, 700)
        await draw(land2, xiaolin, 700)
        await draw(o1, xiaolin, 760)
        await xiaolin.move([533, 280], 260)
        on(s1)
        on(words[1])
        await draw(o2, xiaolin, 760)
        await xiaolin.move([207, 241], 260)
        on(s2)
        on(words[2])
        await xiaolin.move([300, 350], 400)
        xiaolin.act('')
      })()
      const paper = (async () => {
          await clock.wait(900)
          await stick(ayuan, 1)
          await stick(ayuan, 4)
          await clock.wait(200)
          await stick(ayuan, 3)
          ayuan.move([612, 566])
        })(),
        mine = (async () => {
          await clock.wait(1500)
          await stick(you, 5)
          await clock.wait(300)
          await stick(you, 0)
          await stick(you, 2)
          you.move([300, 622])
        })()
      await Promise.all([pen, paper, mine])
      await clock.wait(300)
      await claude.move([16, 72], 900)
      claude.act('work', 7600)
      on(brush)
      claude.move([668, 628], 1100, (x, y) => {
        Object.assign(brush.style, { left: '14px', top: '70px', width: x - 14 + 'px', height: y - 70 + 'px' })
        notes.forEach(n => {
          const b = box(n)
          on(n, x > b.x + 30 && y > b.y + 30, 'picked')
        })
      })
      await clock.wait(1200)
      claude.say('按人和时间排成计划', 2600)
      await clock.wait(500)
      on(brush, false)
      view(1)
      on(plan)
      on(axis)
      lanes.forEach((l, i) => clock.wait(i * 90).then(() => on(l)))
      claude.move([1000, 620], 900)
      await clock.wait(420)
      await Promise.all(notes.map((n, i) => clock.wait(i * 130).then(() => fly(n, byId(n.dataset.task)))))
      notes.forEach(n => on(n, false, 'picked'))
      on(byId('t-test'))
      await clock.wait(260)
      link()
      arrows.forEach((a, i) => clock.wait(i * 160).then(() => on(a)))
      await clock.wait(900)
      on(byId('t-ship'))
      await clock.wait(700)
      const t = byId('t5'),
        b = box(t)
      await ayuan.move([b.x + b.w * 0.6, b.y + b.h * 0.6])
      on(t, true, 'held')
      ayuan.el.classList.add('press')
      ayuan.move([b.x + b.w * 0.6 + 24, b.y + b.h * 0.6 + 2], 800, x => shift(t, x - b.x - b.w * 0.6, 0))
      await clock.wait(860)
      ayuan.el.classList.remove('press')
      on(t, false, 'held')
      xiaolin.move([1222, 498]).then(() => xiaolin.say('四点我来试', 2600))
      await clock.wait(8000)
      on(surf, true, 'fade')
      await clock.wait(420)
      clear()
      on(surf, false, 'fade')
      await clock.wait(200)
    }
  }
  /* Phones: the sketch draws itself once. Then the thumb carries every note into the plan, and back. */
  let drawn = false,
    swept = false,
    begun = false
  async function small() {
    const { xiaolin, ayuan, you, claude } = cur,
      [globe, land1, land2, o1, o2, s1, s2, line] = strokes
    clear()
    follow()
    xiaolin.place(200, 40)
    ayuan.place(420, 500)
    you.place(-60, 500)
    claude.place(-170, 250)
    const pen = (async () => {
        on(words[0])
        await clock.wait(160)
        await draw(line, xiaolin, 260)
        await draw(globe, xiaolin, 520)
        draw(land1, null, 420)
        await draw(land2, xiaolin, 380)
        await draw(o1, xiaolin, 460)
        on(s1)
        on(words[1])
        await draw(o2, xiaolin, 460)
        on(s2)
        on(words[2])
        xiaolin.move([176, 246], 500)
      })(),
      paper = (async () => {
        await clock.wait(500)
        for (const i of [1, 2, 0]) await stick(ayuan, i)
        ayuan.move([330, 356], 700)
      })(),
      mine = (async () => {
        await clock.wait(760)
        for (const i of [3, 5, 4]) await stick(you, i)
        you.move([90, 440], 700)
      })()
    await Promise.all([pen, paper, mine])
    f.rate = 1
    drawn = true
  }
  async function sweep() {
    // the agent gathers up the notes
    await cur.claude.move([4, 286], 380)
    if (!swept || begun) return // a quick thumb is already at the plan
    on(brush)
    await cur.claude.move([382, 462], 520, (x, y) => {
      Object.assign(brush.style, { left: '4px', top: '286px', width: x - 4 + 'px', height: y - 286 + 'px' })
      notes.forEach(n => {
        const b = box(n)
        on(n, swept && x > b.x + 30 && y > b.y + 24, 'picked')
      })
    })
    on(brush, false)
  }
  const leave = () => {
    cur.claude.token++
    on(cur.claude.el, true, 'away')
  }
  function follow() {
    const k = drawn ? clamp((p - 0.2) / 0.56, 0, 1) : 0,
      go = p > 0.06 && drawn
    if (go !== swept) {
      swept = go
      if (go) void sweep()
      else {
        on(brush, false)
        notes.forEach(n => on(n, false, 'picked'))
        cur.claude.move([-170, 250])
      }
    }
    if (k > 0.05) on(brush, false)
    // the agent steps out while the view moves on to the plan: at its corner a name cut in half would stay behind
    if (k > 0.05 !== begun) {
      begun = !begun
      if (begun) leave()
      else if (go) cur.claude.place(382, 462)
    }
    view(EASE.both(clamp(k * 1.15, 0, 1)))
    notes.forEach((n, i) => {
      const u = clamp(k * 1.62 - 0.08 - i * 0.09, 0, 1),
        t = byId(n.dataset.task),
        e = EASE.both(u)
      if (u === n._u) return
      n._u = u
      on(n, u > 0, 'fly')
      on(t, u > 0.8)
      const dx = t.offsetLeft + t.offsetWidth / 2 - n.offsetLeft - n.offsetWidth / 2,
        dy = t.offsetTop + t.offsetHeight / 2 - n.offsetTop - n.offsetHeight / 2
      n.style.translate = u ? `${dx * e}px ${dy * e - Math.sin(Math.PI * u) * 40}px` : ''
      n.style.scale = u ? `${lerp(1, t.offsetWidth / n.offsetWidth, e)} ${lerp(1, t.offsetHeight / n.offsetHeight, e)}` : ''
      n.style.opacity = u > 0.8 ? (1 - u) / 0.2 : ''
    })
    on(plan, k > 0.08)
    on(axis, k > 0.16)
    lanes.forEach((l, i) => on(l, k > 0.14 + i * 0.07))
    on(byId('t-test'), k > 0.9)
    const done = k > 0.97
    if (done !== byId('t-ship').classList.contains('on')) {
      on(byId('t-ship'), done)
      if (done) {
        cur.claude.place(FAR + 60, 510)
        cur.claude.move([FAR + 60, 440], 700)
        cur.xiaolin.place(FAR + 420, 250)
        cur.xiaolin.move([FAR + 190, 346])
      } else if (go) {
        leave()
        cur.xiaolin.move([176, 246], 700)
      }
    }
  }
  return {
    cursors: cur,
    resize() {
      notes.forEach(n => (n._u = -1))
      view(half)
      link()
    },
    hold(x) {
      p = x
      // a quick thumb should not have to wait for the pen
      if (!drawn) f.rate = p > 0.04 ? 3.2 : 1.25
      else follow()
    },
    start: () => (phone ? small() : run()),
    pose() {
      full()
      if (narrow()) {
        view(1)
        return
      }
      for (const [k, x, y] of [
        ['xiaolin', 330, 330],
        ['ayuan', 600, 610],
        ['you', 150, 250],
        ['claude', 1010, 620],
      ])
        cur[k].place(x, y)
    },
    reset: clear,
  }
}
