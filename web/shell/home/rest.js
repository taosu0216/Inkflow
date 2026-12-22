import { $, $$, F, cursorsOf, clamp, lerp, EASE, on, typeInto, root, still } from './core.js'
import { phone } from './world.js'
export function agentsStory() {
  const f = F.agents,
    { clock } = f,
    rows = $$('.term-body > *', f.el),
    ask = $('.term .me .t', f.el),
    text = ask.textContent,
    body = $('.term-body', f.el),
    // the phone's terminal is short and scrolls like a real one
    down = () => phone && body.scrollTo({ top: 1e5, behavior: 'smooth' })
  async function run() {
    for (;;) {
      // on a phone the first steps are already done when the terminal scrolls in
      const done = phone ? 5 : 1
      rows.forEach((r, i) => on(r, i < done))
      if (!phone) await typeInto(clock, ask, text, 34)
      for (const r of rows.slice(done)) {
        await clock.wait(+r.dataset.w || 700)
        on(r)
        down()
      }
      await clock.wait(7000)
    }
  }
  return {
    start: run,
    pose() {
      rows.forEach(r => on(r))
    },
  }
}
export function closeStory(G) {
  const f = F.close,
    { el, clock } = f,
    canvas = $('.horizon', el),
    cur = cursorsOf(f),
    v = { time: Date.UTC(2026, 11, 22, 11, 25), drift: 0 }
  let t = still ? 1e9 : 0
  async function run() {
    const w = canvas.offsetWidth,
      h = canvas.offsetHeight,
      spots = phone
        ? { xiaolin: [w * 0.12, h * 0.5], ayuan: [w * 0.74, h * 0.44], claude: [w * 0.08, h * 0.7], codex: [w * 0.62, h * 0.64] }
        : { xiaolin: [210, 230], ayuan: [1230, 250], claude: [300, 470], codex: [1130, 480], cursor: [1090, 90] },
      wander = phone ? 0.25 : 1
    for (const [k, p] of Object.entries(spots)) cur[k].place(p[0] < w / 2 ? -100 : w + 100, p[1] + 120)
    for (;;) {
      for (const [k, [x, y]] of Object.entries(spots)) {
        cur[k].move([x + (Math.random() * 120 - 60) * wander, y + (Math.random() * 90 - 45) * wander], 1500)
        await clock.wait(260)
      }
      await clock.wait(2600)
    }
  }
  return {
    cursors: cur,
    start: run,
    pose() {
      for (const [k, x, y] of [
        ['xiaolin', 250, 250],
        ['ayuan', 1180, 220],
        ['claude', 330, 470],
        ['codex', 1110, 440],
        ['cursor', 980, 130],
      ])
        cur[k].place(x, y)
    },
    render(dt, density) {
      t += dt
      v.time += dt * 60
      v.drift += dt * 0.0016
      const w = canvas.offsetWidth,
        h = canvas.offsetHeight,
        k = EASE.out(clamp(t / 3200, 0, 1))
      if (w)
        G.globe.draw(canvas, {
          w,
          h,
          dpr: density,
          time: v.time,
          sun: G.sun(v.time),
          bg: '#040506',
          stars: 1,
          lon: 108 + v.drift,
          lat: 8,
          dist: 2.1,
          radius: phone ? w * 1.02 : w * 0.66,
          oy: phone ? -lerp(h * 1.6, w * 1.02 - h * 0.06, k) : -lerp(h * 1.9, w * 0.66 + h * 0.045, k),
          lights: 2,
          dot: 0.8,
          tracks: [{ el: G.data.notable['天宫'], color: '#ffffff', width: 1.8, alpha: 0.7 }],
        })
    },
  }
}
export function copyButtons() {
  const status = $('[data-status]')
  for (const b of $$('[data-copy]')) {
    const label = $('.btn-label', b) || b,
      was = label.textContent
    let timer
    b.addEventListener('click', async () => {
      let ok = true
      try {
        await navigator.clipboard.writeText(b.dataset.copy)
      } catch {
        const t = document.createElement('textarea')
        t.value = b.dataset.copy
        t.style.cssText = 'position:fixed;opacity:0'
        root.append(t)
        t.select()
        ok = document.execCommand('copy')
        t.remove()
        b.focus({ preventScroll: true })
      }
      on(b, ok, 'done')
      label.textContent = ok ? '已复制' : '复制没成功'
      if (b.dataset.done && status) status.textContent = ok ? b.dataset.done : '浏览器不让复制，到下面「连接 agent」里手动选。'
      clearTimeout(timer)
      timer = setTimeout(() => {
        on(b, false, 'done')
        label.textContent = was
        if (b.dataset.done && status) status.textContent = ''
      }, 2600)
    })
  }
}
