import { createCurl, type Flying } from './curl'

type Picture = HTMLCanvasElement
type Flight = { page: number; picture: Picture; at: number; goal: 0 | 1 }
type Spot = { x: number; y: number; scale: number }
type Held = { picture: Picture; x: number; y: number; speed: number; want: { x: number; y: number }; home?: boolean; sent?: { from: Spot; angle: number; to: Spot; at: number; done: () => void } }

const ease = (at: number) => at * at * (3 - 2 * at)
const turning = 620, sending = 460, resting = 5000

/** The top sheet lies in `holder` as a plain picture. Sheets on the move are drawn in `air`, above the whole desk. */
export function createStack(desk: HTMLElement, holder: HTMLElement, air: HTMLElement) {
  const flights = new Map<number, Flight>()
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let shown = 0, top: Picture | undefined, held: Held | undefined
  let curl: ReturnType<typeof createCurl>, missing = false, frame = 0, last = 0, rest = 0

  const lay = (picture?: Picture) => holder.replaceChildren(...picture ? [picture] : [])
  function lift() {
    if (curl || missing || still.matches) return !!curl && !still.matches
    const canvas = document.createElement('canvas')
    curl = createCurl(canvas)
    missing = !curl
    if (curl) air.replaceChildren(canvas)
    return !!curl
  }
  /** A browser allows few of these surfaces at once, so an idle stack gives its own back. */
  function drop() {
    curl?.close()
    curl = undefined
    air.replaceChildren()
  }
  function paint() {
    const outer = desk.getBoundingClientRect(), inner = holder.getBoundingClientRect()
    const place = { left: inner.left - outer.left, top: inner.top - outer.top, width: inner.width, height: inner.height }
    const sheets: Flying[] = [...flights.values()].map(({ page, picture, at }) => ({ picture, turn: Math.max(.0001, ease(at)), depth: -page }))
    if (held) {
      const { sent, x, y, speed } = held, far = Math.min(1, Math.abs(x) / place.width)
      const part = sent ? ease(sent.at) : 0, between = (from: number, to: number) => from + (to - from) * part
      const start = Math.min(1, Math.abs(x) / 36)
      sheets.push({ picture: held.picture, turn: 0, depth: 1, pull: sent
        ? { x: between(sent.from.x, sent.to.x), y: between(sent.from.y, sent.to.y), scale: between(1, sent.to.scale), angle: between(sent.angle, 0), bend: .03 * (1 - part), light: 1.4 }
        : { x, y, scale: 1, angle: -.1 * far, bend: (.026 + Math.min(.03, Math.abs(speed) * .02)) * start, light: start * (.2 + far * 1.3) } })
    }
    curl!.draw(sheets, place, { width: outer.width, height: outer.height }, Math.min(devicePixelRatio || 1, 2))
  }
  function step(now: number) {
    const passed = Math.min(40, now - last)
    last = now
    for (const flight of flights.values()) {
      flight.at = flight.goal ? Math.min(1, flight.at + passed / turning) : Math.max(0, flight.at - passed / turning)
      if (flight.at !== flight.goal) continue
      flights.delete(flight.page)
      if (!flight.goal && flight.page === shown) lay(flight.picture)
    }
    if (held?.sent) {
      const { sent } = held
      sent.at = Math.min(1, sent.at + passed / sending)
      if (sent.at === 1) { held = undefined; back(); sent.done() }
    } else if (held) {
      const part = 1 - Math.exp(-passed / (held.home ? 70 : 42)), before = held.x
      held.x += (held.want.x - held.x) * part
      held.y += (held.want.y - held.y) * part
      held.speed += ((held.x - before) / passed - held.speed) * .2
      if (held.home && Math.abs(held.x) < .6 && Math.abs(held.y) < .6) { lay(held.picture); held = undefined }
    }
    if (!curl) { frame = 0; return }
    paint()
    if (flights.size || held) frame = requestAnimationFrame(step)
    else { frame = 0; rest = window.setTimeout(drop, resting) }
  }
  function run() {
    clearTimeout(rest)
    if (frame) return
    last = performance.now()
    frame = requestAnimationFrame(step)
  }
  /** The page that was taken out is a copy. The stack still has its own. */
  function back() {
    if (!top) return
    const picture = top
    holder.appendChild(picture)
    picture.animate([{ opacity: 0 }, { opacity: 1 }], 260).onfinish = () => { if (top === picture && !held && !flights.size) lay(picture) }
  }
  function land() {
    flights.clear()
    held = undefined
    lay(top)
  }

  return {
    show(page: number, picture: Picture) {
      const before = shown, old = top
      shown = page
      top = picture
      if (held || !before || !old || before === page || !lift()) {
        if (before !== page || !flights.size) land()
        if (curl && !frame) paint()
        return
      }
      for (const flight of flights.values()) flight.goal = flight.page < page ? 1 : 0
      if (page > before) {
        if (!flights.has(before)) flights.set(before, { page: before, picture: old, at: 0, goal: 1 })
        lay(picture)
      } else if (!flights.has(page)) flights.set(page, { page, picture, at: 1, goal: 0 })
      run()
    },
    /** Take hold of the top sheet. What is under it comes into sight. */
    grab(under?: Picture) {
      if (held || !top || !lift()) return false
      flights.clear()
      held = { picture: top, x: 0, y: 0, speed: 0, want: { x: 0, y: 0 } }
      // Drawn in the air first, so the sheet is never missing for a moment.
      paint()
      lay(under)
      run()
      return true
    },
    drag(x: number, y: number) { if (held && !held.home) held.want = { x: x > 0 ? x : x / 5, y: y * .35 } },
    /** Far enough out counts as taken. */
    out: () => !!held && held.want.x > holder.clientWidth * .26,
    release() { if (held) { held.want = { x: 0, y: 0 }; held.home = true } },
    /** The sheet shrinks into `target`. */
    send: (target: DOMRect) => new Promise<void>(done => {
      if (!held) return done()
      const place = holder.getBoundingClientRect(), scale = target.height / place.height
      const { x, y } = held
      held.home = false
      held.sent = { from: { x, y, scale: 1 }, angle: -.1 * Math.min(1, x / place.width), at: 0, done,
        to: { scale, x: target.left - place.left, y: target.bottom - place.bottom } }
      run()
    }),
    close() { cancelAnimationFrame(frame); clearTimeout(rest); held?.sent?.done(); held = undefined; flights.clear(); drop() },
  }
}
