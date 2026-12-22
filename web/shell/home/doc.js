import { $, $$, F, cursorsOf, clamp, on, typeInto } from './core.js'
import { holdY, SORTING } from './flow.js'
import { PAPER } from './hero.js'
import { SHORT } from './swarm.js'
import { canvasMode, phone } from './world.js'
const SAY = {
  now: '每个点是一颗卫星，位置是此刻算出来的。',
  owner: '星链有 11,138 颗，占了三分之二。',
  height: '一万一千多颗挤在 450 到 600 公里这一层，比国际空间站高一点。',
  year: '2025 年一年发射的，是 2020 年以前加起来的三倍多。',
}
/** A live picture inside a document. Picking another order rearranges every dot. */
export function docStory(G) {
  const f = F.doc,
    { el, clock } = f,
    canvas = $('.swarm', el),
    labels = $('.swarm-labels', el),
    bar = $('.sorts', el),
    thumb = $('.thumb', bar),
    fact = $('.fact', el),
    cur = cursorsOf(f),
    talk = $('.margin', el),
    embed = $('.embed', el),
    [ask, answer] = $$('p', talk),
    tab = id => $(`[data-sort=${id}]`, bar)
  let swarm = null,
    W = 0,
    H = 0,
    busy = null,
    now = 'now',
    token = 0,
    chosen = -1e9,
    goal = 0, // how far the thumb is
    p = 0 // how far the picture is, on a phone
  const slide = () => {
    const b = tab(now)
    thumb.style.width = b.offsetWidth + 'px'
    thumb.style.translate = b.offsetLeft + 'px 0'
  }
  function sort(id) {
    if (!swarm || !swarm.sets[id]) return
    now = id
    const my = ++token
    $$('[data-sort]', bar).forEach(b => b.setAttribute('aria-checked', b.dataset.sort === id))
    slide()
    on(labels, false)
    if (swarm.go(id)) busy = { t: 0, ms: 2100 }
    const set = swarm.sets[id]
    setTimeout(() => {
      if (my !== token) return
      labels.innerHTML = set.labels
        .map(l => `<li style="left:${l.x.toFixed(1)}px;top:${l.y.toFixed(1)}px"><b>${l.count.toLocaleString('en')}</b>${(W < 600 && SHORT[l.name]) || l.name}</li>`)
        .join('')
      on(labels)
    }, 1350)
    fact.textContent = SAY[id]
  }
  bar.addEventListener('click', e => {
    const b = e.target.closest('[data-sort]')
    if (b && phone) scrollTo({ top: holdY('doc', REST[b.dataset.sort]), behavior: 'smooth' })
    else if (b) {
      chosen = performance.now()
      sort(b.dataset.sort)
    }
  })
  async function choose(c, id) {
    while (performance.now() - chosen < 14000) await clock.wait(800)
    await c.to(tab(id), 0.5, 0.62)
    await c.press()
    sort(id)
    await clock.wait(260)
    c.move([c.x + 260, c.y + 300])
  }
  async function run() {
    const { xiaolin, ayuan, codex } = cur,
      late = tab('year')
    for (;;) {
      xiaolin.place(1300, 700)
      ayuan.place(-60, 600)
      codex.place(1300, 60)
      late.classList.add('later')
      on(talk, false)
      $$('p', talk).forEach(p => on(p, false))
      on(embed, false, 'asked')
      sort('now')
      await clock.wait(2400)
      await choose(xiaolin, 'owner')
      await clock.wait(4200)
      await choose(xiaolin, 'height')
      await clock.wait(3600)
      await ayuan.to(embed, 0.93, 0.1)
      await ayuan.press()
      on(embed, true, 'asked')
      on(talk)
      const [q, a] = $$('p', talk)
      on(q)
      ayuan.act('type', 6e5)
      await typeInto(clock, $('.t', q), '能不能也按发射年份排？', 60)
      ayuan.act('')
      await clock.wait(700)
      await codex.to(tab('height'), 1.3, 0.7)
      codex.act('work', 2600)
      on(a)
      await typeInto(clock, $('.t', a), '加好了，多了一个按钮。', 30)
      late.classList.remove('later')
      await clock.wait(620)
      slide()
      codex.move([1000, 640])
      await clock.wait(500)
      await choose(ayuan, 'year')
      on(embed, false, 'asked')
      await clock.wait(8000)
    }
  }
  /* Phones: the picture stays in view and the thumb sorts it: every flick carries all the dots into the next order. */
  const ORDER = ['now', 'owner', 'height', 'year'],
    MOVES = SORTING.map(([a, z], i) => [ORDER[i], ORDER[i + 1], a, z]),
    REST = { now: 0, owner: 0.32, height: 0.63, year: 1 }
  let shown = ''
  function follow() {
    const [from, to, a, z] = MOVES.find(m => p < m[3]) || MOVES[2],
      k = clamp((p - a) / (z - a), 0, 1),
      id = k > 0.5 ? to : from,
      asked = p > 0.6
    swarm.from = from
    swarm.to = to
    swarm.k = k
    tab('year').classList.toggle('later', p < 0.67)
    on(talk, asked && p < 0.74)
    fact.style.opacity = asked && p < 0.74 ? 0 : 1
    on(ask, asked)
    on(answer, p > 0.67)
    on(labels, k < 0.04 || k > 0.96)
    if (id !== shown) {
      shown = now = id
      $$('[data-sort]', bar).forEach(b => b.setAttribute('aria-checked', b.dataset.sort === id))
      fact.textContent = SAY[id]
      labels.innerHTML = swarm.sets[id].labels
        .map(l => `<li style="left:${l.x.toFixed(1)}px;top:${l.y.toFixed(1)}px"><b>${l.count.toLocaleString('en')}</b>${SHORT[l.name] || l.name}</li>`)
        .join('')
    }
    slide()
  }
  return {
    cursors: cur,
    lively: () => !!busy || (phone && p !== goal),
    hold(x) {
      goal = x
    },
    start() {},
    pose() {
      for (const [k, x, y] of [
        ['xiaolin', 820, 560],
        ['ayuan', 500, 700],
        ['codex', 1120, 330],
      ])
        cur[k].place(x, y)
    },
    go: () => phone || run(),
    resize() {
      fact.style.opacity = ''
      // on a phone the comment belongs to the picture that stays
      const home = phone ? embed : embed.closest('.win')
      if (talk.parentElement !== home) home.append(talk)
      slide()
      if (G.swarm) {
        const w = canvas.offsetWidth,
          h = canvas.offsetHeight
        if (w === W && h === H) return
        W = w
        H = h
        swarm = G.swarm
        const s = G.sorts,
          small = !canvasMode && W < 600
        swarm.add('now', swarm.now(Math.min(H * 0.4, W * (small ? 0.36 : 0.3))))
        for (const id of ['owner', 'height', 'year']) swarm.add(id, small ? swarm.rows(s[id], W, H) : swarm.discs(s[id], W, H, id === 'year' ? 10 : 14, id === 'year' ? 66 : 98))
        if (phone) {
          shown = ''
          return follow()
        }
        swarm.from = swarm.to = now
        swarm.k = 1
        sort(now)
      }
    },
    render(dt, density) {
      if (!swarm) this.resize()
      if (!swarm) return
      if (busy) {
        busy.t += dt
        swarm.k = Math.min(1, busy.t / busy.ms)
        if (swarm.k >= 1) busy = null
      }
      if (phone && p !== goal) {
        // Thousands of dots at the speed of a thumb would only flicker. They take about two seconds for a new order, and hurry when far behind.
        const far = goal - p,
          most = dt * 0.00012 * (1 + 4 * Math.max(0, Math.abs(far) - 0.35))
        p = Math.abs(far) <= most ? goal : p + Math.sign(far) * most
        follow()
      }
      swarm.turn += dt * (phone ? 0.00006 : 0.00022)
      swarm.draw(canvas, { w: W, h: H, dpr: density, colors: PAPER, sizes: [1, 1.05, 1.4, 1.3, 1, 2.6], size: W < 600 ? 1.4 : 2 })
    },
  }
}
