import { registerAnchors, type AnchorHost, type ContentAnchor } from '../shell/anchors'
import type { attachBridge } from './bridge'

type Element = Extract<ContentAnchor, { kind: 'element' }>
type Found = { x: number; y: number; hidden: boolean } | null
const key = ({ selector, text, x, y }: Element) => JSON.stringify([selector, text, x, y])

/** Keeps comment markers on their elements while an isolated page scrolls, resizes or is rewritten. */
export function pageAnchors(frame: HTMLIFrameElement) {
  let bridge: ReturnType<typeof attachBridge> | undefined
  const watched = new Map<string, Element>(), found = new Map<string, Found>()
  let queued = false
  function watch() {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      bridge?.watch([...watched].map(([key, { selector, text, x, y }]) => ({ key, selector, text, x, y })))
    })
  }
  const host: AnchorHost = {
    async capture(point) {
      const box = frame.getBoundingClientRect()
      const place = await bridge?.capture(point.x - box.left, point.y - box.top)
      return place ? { kind: 'element', epoch: '', ...place } : undefined
    },
    resolve(anchor, reveal) {
      if (anchor.kind !== 'element') return null
      const id = key(anchor)
      if (!watched.has(id)) { watched.set(id, anchor); watch() }
      const place = found.get(id)
      if (!place) return place
      if (place.hidden) return
      const box = frame.getBoundingClientRect()
      if (place.x >= 0 && place.x <= box.width && place.y >= 0 && place.y <= box.height) return { x: box.left + place.x, y: box.top + place.y }
      if (!reveal) return
      bridge?.reveal(anchor)
      return { x: box.left + Math.max(0, Math.min(box.width, place.x)), y: box.top + box.height / 2 }
    },
  }
  const { changed, dispose } = registerAnchors(frame, host)
  return {
    connect(next: typeof bridge) { bridge = next; found.clear(); if (watched.size) watch() },
    update(places: [string, Found][]) { places.forEach(([id, place]) => found.set(id, place)); changed() },
    dispose,
  }
}
