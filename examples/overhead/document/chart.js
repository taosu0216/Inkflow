// Every working satellite as one dot, in four different orders.
import { readOrbits } from '../../../web/shell/home/globe.js'
import { Swarm, SORTS, SHORT } from '../../../web/shell/home/swarm.js'
import orbits from '../../../web/shell/home/orbits.bin'
const $ = s => document.querySelector(s),
  COLORS = ['#e8622c', '#12a07a', '#e9a400', '#e8476a', '#2c323a', '#ff5a2e'],
  still = matchMedia('(prefers-reduced-motion: reduce)').matches
const SAY = {
  now: '每个点是一颗卫星，位置是此刻算出来的。',
  owner: '星链有 11,138 颗，占了三分之二。',
  height: '一万一千多颗挤在 450 到 600 公里这一层，比国际空间站高一点。',
  year: '2025 年一年发射的，是 2020 年以前加起来的三倍多。',
}
const canvas = $('canvas'),
  list = $('ul'),
  fact = $('.fact'),
  tabs = [...document.querySelectorAll('[data-sort]')],
  thumb = $('i')
async function start() {
  const data = await readOrbits(await new Response(new Blob([Uint8Array.from(atob(orbits), c => c.charCodeAt(0))])).arrayBuffer()),
    source = document.createElement('canvas'),
    gl = source.getContext('webgl2', { premultipliedAlpha: true })
  if (!gl) throw Error('no webgl2')
  const swarm = new Swarm({ canvas: source, gl, data }),
    sorts = SORTS(data)
  let W = 0,
    H = 0,
    now = 'owner',
    moving = 0,
    token = 0
  const slide = () => {
    const b = tabs.find(b => b.dataset.sort === now)
    thumb.style.width = b.offsetWidth + 'px'
    thumb.style.translate = b.offsetLeft + 'px 0'
  }
  function show(id) {
    now = id
    const mine = ++token,
      set = swarm.sets[id],
      jump = !swarm.go(id) || still
    tabs.forEach(b => b.setAttribute('aria-checked', b.dataset.sort === id))
    slide()
    fact.textContent = SAY[id]
    list.classList.remove('on')
    if (jump) swarm.k = 1
    else moving = 1
    setTimeout(
      () => {
        if (mine !== token) return
        list.innerHTML = set.labels
          .map(l => `<li style="left:${l.x.toFixed(1)}px;top:${l.y.toFixed(1)}px"><b>${l.count.toLocaleString('en')}</b>${(W < 600 && SHORT[l.name]) || l.name}</li>`)
          .join('')
        list.classList.add('on')
      },
      jump ? 0 : 1350,
    )
  }
  function fit() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || (w === W && h === H)) return
    W = w
    H = h
    const small = W < 600
    swarm.add('now', swarm.now(Math.min(H * 0.4, W * 0.3)))
    for (const id of ['owner', 'height', 'year']) swarm.add(id, swarm.discs(sorts[id], W, H, small ? 4 : id === 'year' ? 10 : 12, small ? 40 : id === 'year' ? 60 : 92))
    swarm.from = swarm.to = now
    swarm.k = 1
    show(now)
  }
  tabs.forEach(b => b.addEventListener('click', () => show(b.dataset.sort)))
  new ResizeObserver(fit).observe(canvas)
  fit()
  let last = 0
  const frame = t => {
    requestAnimationFrame(frame)
    const dt = Math.min(50, t - last)
    last = t
    if (document.hidden || !W) return
    if (moving) {
      swarm.k = Math.min(1, swarm.k + dt / 2100)
      if (swarm.k >= 1) moving = 0
    }
    if (!still) swarm.turn += dt * 0.00022
    if (moving || now === 'now' || !frame.done) {
      swarm.draw(canvas, { w: W, h: H, dpr: Math.min(2, devicePixelRatio || 1), colors: COLORS, sizes: [1, 1.05, 1.4, 1.3, 1, 2.6], size: W < 600 ? 1.4 : 2 })
    }
  }
  requestAnimationFrame(frame)
}
start().catch(e => {
  document.body.classList.add('plain')
  console.info(e.message)
})
