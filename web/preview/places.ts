import { elementKey as key, pickEvent, placeAnchor, registerAnchors, threadEvent, wordsEvent, type AnchorHost, type ChosenWords, type ContentAnchor, type Edge, type PickDetail, type Picking } from '../shell/anchors'
import type { attachBridge } from './bridge'

type Element = Extract<ContentAnchor, { kind: 'element' }>
type Found = { x: number; y: number; top?: number; bottom?: number; foot?: { x: number; y: number }; box?: Edge; hidden: boolean } | null
/** The page can send anything, so only what has the right shape is passed on, moved to where the frame stands. */
function wordsIn(frame: HTMLIFrameElement, value: unknown): ChosenWords | undefined {
  const { selector, text, quote, x, y, start, end } = (value ?? {}) as Record<string, unknown>
  if (typeof selector !== 'string' || !selector || selector.length > 220 || typeof text !== 'string' || typeof quote !== 'string' || !quote.trim()) return
  if (![x, y].every(part => typeof part === 'number' && part >= 0 && part <= 1)) return
  const box = frame.getBoundingClientRect(), within = (at: number, from: number, to: number) => Math.max(from, Math.min(to, at))
  const moved = (edge: unknown) => {
    const { left, right, top, bottom } = (edge ?? {}) as Record<string, number>
    if (![left, right, top, bottom].every(Number.isFinite)) return
    return { left: within(box.left + left, box.left, box.right), right: within(box.left + right, box.left, box.right), top: within(box.top + top, box.top, box.bottom), bottom: within(box.top + bottom, box.top, box.bottom) }
  }
  const first = moved(start), last = moved(end)
  return first && last && { place: { selector, text: text.slice(0, 60), x: x as number, y: y as number }, quote: quote.slice(0, 300), start: first, end: last, frame: box }
}

/** The same care for what a person points at or frames. The part outside the window is not drawn. */
function pickedIn(frame: HTMLIFrameElement, value: unknown): PickDetail {
  const { over, framing, place } = (value ?? {}) as { over?: Partial<Edge>; framing?: unknown; place?: Record<string, unknown> }
  const { left, right, top, bottom } = over ?? {}
  if (![left, right, top, bottom].every(Number.isFinite)) return {}
  const box = frame.getBoundingClientRect(), edge = { left: box.left + left!, right: box.left + right!, top: box.top + top!, bottom: box.top + bottom! }
  if (!place) return { over: edge, framing: !!framing }
  const { selector, text, covers, x, y, w, h } = place
  if (typeof selector !== 'string' || !selector || selector.length > 220 || typeof text !== 'string' || typeof covers !== 'string') return {}
  const found = placeAnchor({ kind: 'element', epoch: '', selector, text: text.slice(0, 60), x, y, ...w !== undefined && { w, h } } as ContentAnchor, covers.trim())
  return found ? { picked: { ...found, label: framing ? '框选的区域' : w === undefined ? '页面上的这一处' : '选中的元素', box: edge } } : {}
}

const moved = (frame: DOMRect, box?: Edge) => box && { box: { left: frame.left + box.left, right: frame.left + box.right, top: frame.top + box.top, bottom: frame.top + box.bottom } }

/** Keeps comment markers on their elements while an isolated page scrolls, resizes or is rewritten. */
export function pageAnchors(frame: HTMLIFrameElement) {
  let bridge: ReturnType<typeof attachBridge> | undefined
  const watched = new Map<string, Element>(), found = new Map<string, Found>()
  let queued = false, shaded: [string[], string] = [[], ''], picking: Picking = 'off'
  const root = frame.closest('.if-surface')
  const tell = (detail?: ChosenWords) => root?.dispatchEvent(new CustomEvent(wordsEvent, { detail }))
  function watch() {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      bridge?.watch([...watched].map(([key, { selector, text, x, y, quote, w, h }]) => ({ key, selector, text, x, y, quote, w, h })))
    })
  }
  const host: AnchorHost = {
    locate(anchor) {
      if (anchor.kind !== 'element') return null
      const id = key(anchor)
      if (!watched.has(id)) { watched.set(id, anchor); watch() }
      const place = found.get(id)
      if (!place || place.hidden) return place && undefined
      const box = frame.getBoundingClientRect(), { top = place.y, bottom = place.y, foot = { x: place.x, y: bottom } } = place
      return { x: box.left + place.x, y: box.top + place.y, above: box.top + top, below: box.top + bottom, foot: { x: box.left + foot.x, y: box.top + foot.y }, ...moved(box, place.box) }
    },
    resolve(anchor, reveal) {
      if (anchor.kind !== 'element') return null
      const id = key(anchor)
      if (!watched.has(id)) { watched.set(id, anchor); watch() }
      const place = found.get(id)
      if (!place) return place
      if (place.hidden) return
      const box = frame.getBoundingClientRect()
      if (place.box) {
        const { left, right, top, bottom } = place.box
        // Any part of it in sight will do.
        if (right > 0 && left < box.width && bottom > 0 && top < box.height) return { x: box.left + Math.min(place.x, box.width), y: box.top + Math.max(0, place.y), above: box.top + top, below: box.top + bottom, foot: { x: box.left + left, y: box.top + bottom }, ...moved(box, place.box) }
      } else if (place.x >= 0 && place.x <= box.width && place.y >= 0 && place.y <= box.height) {
        const { top, bottom } = place
        // A marker can clear something the height of a heading or a button. Taller areas are marked at the point itself.
        const clear = top !== undefined && bottom !== undefined && top <= place.y && place.y <= bottom && bottom - top <= 96 ? { above: box.top + top, below: box.top + bottom } : {}
        return { x: box.left + place.x, y: box.top + place.y, ...clear }
      }
      if (!reveal) return
      bridge?.reveal({ ...anchor, key: id })
      return { x: box.left + Math.max(0, Math.min(box.width, place.x)), y: box.top + box.height / 2 }
    },
    picking(on) { picking = on; bridge?.pick(on) },
    shade(anchors, active) {
      const elements = anchors.filter(anchor => anchor.kind === 'element' && !!anchor.quote) as Element[]
      for (const anchor of elements) if (!watched.has(key(anchor))) { watched.set(key(anchor), anchor); watch() }
      const keys = elements.map(key), current = active?.kind === 'element' ? key(active) : ''
      shaded = [keys, current]
      // After the places, so the page knows the words it is to shade.
      queueMicrotask(() => bridge?.shade(keys, current))
    },
  }
  const { changed, dispose } = registerAnchors(frame, host)
  return {
    connect(next: typeof bridge) {
      bridge = next
      found.clear()
      bridge?.select(true)
      bridge?.pick(picking)
      if (watched.size) watch()
      if (shaded[0].length) queueMicrotask(() => bridge?.shade(...shaded))
    },
    opened(key: string) { if (!key || watched.has(key)) root?.dispatchEvent(new CustomEvent(threadEvent, { detail: key })) },
    selected(value: unknown) {
      const words = wordsIn(frame, value)
      tell(words && { ...words, clear: () => bridge?.select(false) })
    },
    picked(value: unknown) { root?.dispatchEvent(new CustomEvent<PickDetail>(pickEvent, { detail: pickedIn(frame, value) })) },
    update(places: [string, Found][]) {
      for (const entry of places) {
        if (!Array.isArray(entry) || !watched.has(entry[0])) continue
        const [id, place] = entry
        // The page can send anything. A place that is not all numbers is one that was not found.
        const { x, y, top, bottom, foot, box } = place ?? {}
        const sound = place && [x, y, top ?? 0, bottom ?? 0, foot?.x ?? 0, foot?.y ?? 0, ...box ? [box.left, box.right, box.top, box.bottom] : []].every(Number.isFinite)
        found.set(id, sound ? place : null)
      }
      changed()
    },
    dispose() { tell(); dispose() },
  }
}
