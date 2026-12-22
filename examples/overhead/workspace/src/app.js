// A workspace for several agents. The code on the left is the scene on the right.
import { loadGlobe, Globe, sunAt, gmst } from '../../../../web/shell/home/globe.js'
import { createAde } from '../../../../web/shell/home/ade.js'
import orbits from '../../../../web/shell/home/orbits.bin'
const T0 = Date.UTC(2026, 11, 22, 11, 25),
  jobs = new Set(),
  host = document.querySelector('.ade-host')
const clock = { tween: (ms, ease, fn) => new Promise(done => jobs.add({ t: 0, ms, fn, done })), wait: ms => clock.tween(ms) }
const sun = t => {
  const s = sunAt(T0),
    a = gmst(t) - gmst(T0),
    c = Math.cos(a),
    n = Math.sin(a)
  return [s[0] * c - s[1] * n, s[0] * n + s[1] * c, s[2]]
}
async function start() {
  const bytes = await new Response(new Blob([Uint8Array.from(atob(orbits), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const asset = path => (window.inkflow?.asset && !path.startsWith('data:') ? window.inkflow.asset('/' + path) : path) // the name may already be an address
  const globe = new Globe(await loadGlobe({ orbits: bytes, day: asset('day.webp'), aux: asset('aux.webp'), direct: true })),
    ade = createAde(host, { globe, data: globe.data, sun }, clock)
  let last = performance.now()
  const frame = now => {
    requestAnimationFrame(frame)
    const dt = Math.min(50, now - last)
    last = now
    if (document.hidden) return
    for (const j of jobs) {
      j.t += dt
      if (j.t >= j.ms) {
        jobs.delete(j)
        j.done()
      }
    }
    ade.render(dt, Math.min(2, devicePixelRatio || 1))
  }
  requestAnimationFrame(frame)
  await clock.wait(900)
  if (ade.busyUser()) return
  await ade.edit('lights', '1.6')
  await ade.print('<p><i class="b g"></i>灯光接上了，亮度 1.6。你也可以直接改 <b>scene.ts</b> 里的数字。</p>')
  ade.state('photo', 'done', '改好了，等你看')
}
start().catch(e => console.info(e.message))
