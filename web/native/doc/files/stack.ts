import { createCurl, type Flying } from './curl'

type Picture = HTMLCanvasElement
export type Tab = NonNullable<Flying['tab']>
type Flight = { page: number; picture: Picture; at: number; speed: number; aim: number; goal: 0 | 1; tab?: Tab }
type Point = { x: number; y: number }
type Pose = Point & { angle: number; scale: number }
type Held = { picture: Picture; page: number; tab?: Tab; grip: Point; pull: Point; want: Point; speed: number; lean: number; shine: number; loose?: 'home' | 'out'; sent?: { from: Pose; to: Pose; at: number; half?: () => void; done: () => void } }

/** How far the whole stack leans, as in the stylesheet. */
export const tilt = -1.5 * Math.PI / 180
/** A turning page is pulled along by a spring without a bounce: slow enough to follow with the eye, over in under half a second. */
const stiff = 26, turning = .27, sending = 880, resting = 5000

const curve = (x1: number, y1: number, x2: number, y2: number) => (x: number) => {
  let low = 0, high = 1, t = x
  for (let step = 0; step < 18; step++) {
    t = (low + high) / 2
    if (3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3 < x) low = t
    else high = t
  }
  return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3
}
// Down first and across later, so the sheet comes round in an arc.
const shrink = curve(.7, .1, .3, 1), fall = curve(.7, .1, .2, 1), cross = curve(.8, -.2, .3, .8)

/** The top sheet lies in `holder` as a plain picture. Sheets on the move are drawn in `air`, which leans with the stack and is as large as the desk. */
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
  /** Where a held sheet is. It turns around the point it is held by. */
  function pose({ pull, grip, lean }: Held): Pose {
    const c = Math.cos(lean), n = Math.sin(lean)
    return { x: pull.x + grip.x - (c * grip.x - n * grip.y), y: pull.y + grip.y - (n * grip.x + c * grip.y), angle: lean, scale: 1 }
  }
  /** A wide sheet is pulled past the text column. There is room up to the edge of the page, less what the lean takes. */
  function beyond() {
    const page = desk.closest('.ink-page')
    if (!page) return 0
    return Math.max(0, Math.min(320, Math.floor(page.getBoundingClientRect().left + page.clientWidth - desk.getBoundingClientRect().right) - 10))
  }
  function paint() {
    const stack = air.parentElement!, width = holder.offsetWidth, height = holder.offsetHeight
    const place = { left: stack.offsetLeft, top: stack.offsetTop, width, height }, view = { width: desk.clientWidth + beyond(), height: desk.clientHeight }
    Object.assign(air.style, { left: -place.left + 'px', top: -place.top + 'px', width: view.width + 'px', height: view.height + 'px' })
    const sheets: Flying[] = [...flights.values()].map(({ page, picture, at, tab }) => ({ picture, tab, turn: Math.min(1, Math.max(.0001, at)), depth: -page }))
    if (held) {
      const { sent, picture, tab, shine } = held
      const at = sent ? (key: keyof Pose, part: (x: number) => number) => sent.from[key] + (sent.to[key] - sent.from[key]) * part(sent.at) : undefined
      const now = at ? { x: at('x', cross), y: at('y', fall), scale: at('scale', shrink), angle: at('angle', x => Math.min(1, x * 3)) } : pose(held)
      sheets.push({ picture, turn: 0, depth: 1, tab: tab && { ...tab, out: tab.out * Math.min(1, shine * 1.6) },
        pull: { ...now, bend: .1 * shine, shine, rise: .11 * Math.min(1, Math.hypot(now.x, now.y) / 40), light: 1.12 - 1.7 * Math.max(0, now.x) / width } })
    }
    curl!.draw(sheets, place, view, Math.min(devicePixelRatio || 1, 2))
  }
  function step(now: number) {
    const passed = Math.min(40, now - last)
    last = now
    for (const flight of flights.values()) {
      for (let left = passed / 1000; left > 0; left -= .004) {
        const part = Math.min(left, .004)
        flight.aim = flight.goal ? Math.min(1, flight.aim + part / turning) : Math.max(0, flight.aim - part / turning)
        flight.speed += (stiff * stiff * (flight.aim - flight.at) - 2 * stiff * flight.speed) * part
        flight.at += flight.speed * part
      }
      if (Math.abs(flight.goal - flight.at) > .003) continue
      flights.delete(flight.page)
      if (!flight.goal && flight.page === shown) lay(flight.picture)
    }
    if (held) {
      const { sent, pull, want } = held, toward = (ms: number) => 1 - Math.exp(-passed / ms)
      held.shine += ((held.loose ? 0 : Math.min(1, Math.hypot(pull.x, pull.y) / 26)) - held.shine) * toward(held.loose ? 70 : 60)
      if (sent) {
        sent.at = Math.min(1, sent.at + passed / sending)
        if (sent.at > .56 && sent.half) { sent.half(); sent.half = undefined }
        if (sent.at === 1) { held = undefined; sent.done() }
      } else {
        const part = toward(held.loose === 'home' ? 65 : 16), before = pull.x
        pull.x += (want.x - pull.x) * part
        pull.y += (want.y - pull.y) * part
        if (passed) held.speed += ((pull.x - before) / passed - held.speed) * toward(90)
        // It hangs back a little while it is moving.
        const lean = -.05 * Math.max(0, pull.x) / holder.offsetWidth - Math.max(-.045, Math.min(.045, held.speed * .16))
        held.lean += (lean - held.lean) * toward(70)
        if (held.loose === 'home' && Math.abs(pull.x) < .6 && Math.abs(pull.y) < .6) { lay(held.picture); held = undefined }
      }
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
  function land() {
    flights.clear()
    held?.sent?.done()
    held = undefined
    lay(top)
  }

  return {
    /** `leaving` is the label on the sheet that goes away, `coming` the one on the sheet that returns. */
    show(page: number, picture: Picture, leaving?: Tab, coming?: Tab) {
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
        if (!flights.has(before)) flights.set(before, { page: before, picture: old, at: 0, aim: 0, speed: 0, goal: 1, tab: leaving })
        lay(picture)
      } else if (!flights.has(page)) flights.set(page, { page, picture, at: 1, aim: 1, speed: 0, goal: 0, tab: coming })
      run()
    },
    /** Take hold of the top sheet, at a point measured from its middle. What is under it comes into sight. */
    grab(under?: Picture, grip: Point = { x: 0, y: 0 }, tab?: Tab) {
      if (held || !top || !lift()) return false
      flights.clear()
      held = { picture: top, page: shown, tab, grip, pull: { x: 0, y: 0 }, want: { x: 0, y: 0 }, speed: 0, lean: 0, shine: 0 }
      // Drawn in the air first, so the sheet is never missing for a moment.
      paint()
      lay(under)
      run()
      return true
    },
    drag(x: number, y: number) { if (held && !held.loose) held.want = { x: x > 0 ? x : x / 5, y } },
    /** Far enough out counts as taken. */
    out: () => !!held && held.want.x > holder.offsetWidth * .3,
    /** Let go: it flattens where it is, or goes back onto the stack. */
    release(where: 'home' | 'out') { if (held) { if (where === 'home') held.want = { x: 0, y: 0 }; held.loose = where } },
    /** The sheet shrinks into `target`. Half way there, the stack gets its own copy of the page back. */
    send: (target: DOMRect, half: () => void) => new Promise<void>(done => {
      if (!held) { half(); return done() }
      const sheet = held, place = holder.getBoundingClientRect(), scale = target.height / holder.offsetHeight
      const x = (target.left + target.right - place.left - place.right) / 2, y = (target.top + target.bottom - place.top - place.bottom) / 2
      sheet.loose = 'out'
      sheet.sent = { from: pose(sheet), at: 0, done,
        // The air leans with the stack. The place it goes to does not.
        to: { scale, angle: -tilt, x: x * Math.cos(tilt) + y * Math.sin(tilt), y: y * Math.cos(tilt) - x * Math.sin(tilt) },
        half() {
          half()
          if (shown === sheet.page && holder.firstChild !== sheet.picture) flights.set(shown, { page: shown, picture: sheet.picture, at: 1, aim: 1, speed: 0, goal: 0 })
        } }
      run()
    }),
    close() { cancelAnimationFrame(frame); clearTimeout(rest); held?.sent?.done(); held = undefined; flights.clear(); drop() },
  }
}
