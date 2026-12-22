import { root, $, frames, F, still, fine, on } from './core.js'
import { layout, step, navigation, canvasMode, shotY, dpr } from './world.js'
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
import orbits from './orbits.bin?url'
import { startCreating, recentWorks } from './works.js'
import { Swarm, SORTS } from './swarm.js'
const G = { lib, globe: null, data: null, swarm: null, sun: t => heldSun(lib, t), shotY },
  stories = {}
let previous = performance.now(),
  begun = new Set()
function frame(now) {
  requestAnimationFrame(frame)
  const dt = Math.min(50, now - previous)
  previous = now
  if (canvasMode) step(now, dt, stories)
  else if (!still) travel(now, dt, stories)
  if (document.hidden) return
  for (const f of frames) {
    const s = stories[f.id]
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
    if (G.globe && s.render && (!still || !f.painted)) {
      s.render(still ? 0 : dt, Math.min(2, dpr * (canvasMode ? Math.min(1.25, Math.max(0.6, 1)) : 1)))
      f.painted = still
    }
  }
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
    stage.addEventListener('pointermove', e => {
      tag.style.transform = `translate3d(${e.clientX + 12}px,${e.clientY + 17}px,0)`
      on(tag, !e.target.closest('a,button,code,input,textarea,.note,.task,.ade'))
    })
    stage.addEventListener('pointerleave', () => on(tag, false))
  }
  previous = performance.now()
  requestAnimationFrame(frame)
  try {
    const assets = await lib.loadGlobe({ orbits, day, aux })
    G.globe = new lib.Globe(assets)
    G.data = G.globe.data
    G.swarm = new Swarm(G.globe)
    G.sorts = SORTS(G.data)
    for (const s of Object.values(stories)) s.resize?.()
    frames.forEach(f => (f.painted = false))
    on(root, true, 'has-globe')
  } catch (e) {
    on(root, true, 'no-globe')
    console.info('globe', e.message.slice(0, 300))
  }
}
// For looking at a scene from the console and in tests.
window.inkHome = { stories, G }
