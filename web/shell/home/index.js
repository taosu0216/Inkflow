import { root, $, $$, frames, F, still, fine, on } from './core.js'
import { layout, step, navigation, canvasMode, shotY, dpr, cam } from './world.js'
import { travel, header } from './flow.js'
import { heroStory, heldSun } from './hero.js'
import { boardStory } from './board.js'
import { docStory } from './doc.js'
import { adeStory } from './ade-story.js'
import { pickStory } from './pick.js'
import { agentsStory, closeStory, copyButtons } from './rest.js'
import * as lib from './globe.js'
import day from './day.webp'
import aux from './aux.webp'
import daySmall from './day-small.webp'
import auxSmall from './aux-small.webp'
import orbits from './orbits.bin?url'
import { startCreating, recentWorks } from './works.js'
import { Swarm, SORTS } from './swarm.js'
const G = { lib, globe: null, data: null, swarm: null, sun: t => heldSun(lib, t), shotY },
  stories = {}
let previous = performance.now(),
  begun = new Set(),
  detail = 1, // lowered on machines that cannot keep up
  slow = 0
const LIVE = 14, // at most 60 pictures a second, however fast the screen is
  CALM = 30, // and 30 while the picture only drifts
  AWAY = 48 // about 20 when nobody has touched the page for a while, or another window is in use
const density = () => dpr * detail
let touched = performance.now()
for (const n of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'scroll', 'touchmove']) addEventListener(n, () => (touched = performance.now()), { passive: true, capture: true })
function frame(now) {
  requestAnimationFrame(frame)
  const passed = now - previous,
    dt = Math.min(50, passed)
  previous = now
  if (document.hidden) return
  if (passed > 26 && passed < 200) slow++
  else slow = Math.max(0, slow - 0.34)
  if (slow > 18 && detail > 0.6) {
    detail *= 0.8
    slow = 0
  }
  // While the camera is on its way the scenes hold their picture, and the machine has all its time for the move.
  const travelling = canvasMode ? step(now, dt, stories) : still ? false : travel(now, dt, stories),
    away = !document.hasFocus() || now - touched > 40000
  for (const f of frames) {
    const s = stories[f.id],
      live = f.active && travelling !== true
    if (live !== f.live) f.el.toggleAttribute('data-live', (f.live = live))
    if (!f.active || f.el.hidden || !s) continue
    if (!still) {
      if (!f.started) {
        f.started = true
        s.start?.()
      }
      if (G.globe && s.go && !begun.has(f.id)) {
        begun.add(f.id)
        s.go()
      }
      f.clock.tick(dt * (f.rate || 1))
    }
    if (!G.globe || !s.render || (still && f.painted) || (travelling === true && f.painted)) continue
    const gap = still ? 0 : travelling === f.id || s.lively?.() ? LIVE : away ? AWAY : CALM
    if (now - (f.drawn || 0) < gap) continue
    s.render(still ? 0 : Math.min(120, now - (f.drawn || now)), density())
    f.drawn = now
    f.painted = true
  }
}
/* Everything a scene needs is made ready while the reader is still on the first one: buffers, programs and a first picture. */
function warm() {
  const idle = window.requestIdleCallback ? fn => requestIdleCallback(fn, { timeout: 900 }) : fn => setTimeout(fn, 90),
    wide = Math.max(...$$('canvas').map(c => c.offsetWidth)),
    high = Math.max(...$$('canvas').map(c => (c.classList.contains('ground') ? 0 : c.offsetHeight))),
    jobs = [() => G.globe.reserve(wide * density(), high * density())]
  for (const f of frames)
    jobs.push(() => {
      const s = stories[f.id]
      if (!s?.render || f.painted) return
      s.ready?.()
      s.render(0, density())
      f.painted = true
    })
  const next = () => {
    jobs.shift()?.()
    if (jobs.length) idle(next)
  }
  idle(next)
}
/** The page is already complete. Scripts add the scenes, one-click creation, copying and the visitor's own works. */
export async function startHome() {
  if (!still && innerWidth <= 760 && innerHeight > 460) on(root, true, 'is-phone')
  copyButtons()
  startCreating()
  void recentWorks()
  await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 600))])
  Object.assign(stories, { hero: heroStory(G), board: boardStory(), doc: docStory(G), web: adeStory(G), pick: pickStory(G), agents: agentsStory(), close: closeStory(G) })
  navigation()
  header()
  layout(stories)
  if (still) stories.web.still()
  let timer
  addEventListener('resize', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      layout(stories)
      frames.forEach(f => (f.painted = false))
    }, 140)
  })
  if (location.hash && canvasMode && F[location.hash.slice(1)]) scrollTo(0, shotY(location.hash.slice(1)))
  if (fine) {
    const tag = $('.you-tag'),
      stage = $('.stage')
    let told = 0
    stage.addEventListener('pointermove', e => {
      if (e.timeStamp - told > 160) {
        told = e.timeStamp
        for (const f of frames) if (f.live) f.faces?.act('you', 'move', 900)
      }
      tag.style.transform = `translate3d(${e.clientX + 12}px,${e.clientY + 17}px,0)`
      on(tag, !e.target.closest('a,button,code,input,textarea,.note,.task,.ade'))
    })
    stage.addEventListener('pointerleave', () => on(tag, false))
  }
  previous = performance.now()
  requestAnimationFrame(frame)
  try {
    const small = innerWidth <= 760,
      assets = await lib.loadGlobe({ orbits, day: small ? daySmall : day, aux: small ? auxSmall : aux })
    const globe = new lib.Globe(assets),
      swarm = new Swarm(globe)
    await Promise.all([globe.ready(), swarm.ready()])
    G.data = globe.data
    G.swarm = swarm
    G.globe = globe
    G.sorts = SORTS(G.data)
    for (const s of Object.values(stories)) s.resize?.()
    frames.forEach(f => (f.painted = false))
    on(root, true, 'has-globe')
    if (!still) warm()
  } catch (e) {
    on(root, true, 'no-globe')
    console.info('globe', e.message.slice(0, 300))
  }
}
// For looking at a scene from the console and in tests.
window.inkHome = { stories, G, cam }
