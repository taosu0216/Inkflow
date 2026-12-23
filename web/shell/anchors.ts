import type { Point } from './geometry'
import { anchorPoint } from './geometry'

export type ContentAnchor = { epoch: string } & (
  | { kind: 'text'; position: string; offset: number; end?: string; quote?: string }
  | ({ kind: 'embed'; position: string } & Point)
  | ({ kind: 'board'; id?: string } & Point)
  /** A place inside one element of a web page. The text tells a moved element from a different one. */
  | ({ kind: 'element'; selector: string; text: string; quote?: string } & Point)
)
export type Marker = Point & { insets?: { top: number; bottom: number }; range?: Range; above?: number; below?: number; foot?: Point }
export type AnchorHost = {
  // Missing content is different from a marker that is simply scrolled out of view.
  resolve(anchor: ContentAnchor, reveal: boolean): Marker | null | undefined
  /** Position regardless of scrolling, for notes that sit beside the content. */
  locate?(anchor: ContentAnchor): Marker | null | undefined
  /** A web page shades its own words, because nothing outside its frame can. */
  shade?(anchors: ContentAnchor[], active?: ContentAnchor): void
}

type Edge = { left: number; right: number; top: number; bottom: number }
/** Words chosen inside a web page, and where they stand on the screen. */
export type ChosenWords = { place: { selector: string; text: string } & Point; quote: string; start: Edge; end: Edge; frame: Edge; clear?: () => void }
export const wordsEvent = 'inkflow:words'
/** A press inside a web page: on the words of a discussion, named by elementKey, or on nothing that is discussed. */
export const threadEvent = 'inkflow:thread'
export const elementKey = ({ selector, text, x, y, quote }: Extract<ContentAnchor, { kind: 'element' }>) => JSON.stringify([selector, text, x, y, ...quote ? [quote] : []])

const prefix = 'ink:1:'
const position = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9+/]{1,120}={0,2}$/.test(value)
const surfaces = new WeakMap<Element, AnchorHost>()
const eventName = 'inkflow:marker-layout'

export function registerAnchors(node: Element, target: AnchorHost) {
  const root = node.closest('.if-surface')
  const changed = () => root?.dispatchEvent(new Event(eventName))
  if (root) {
    surfaces.set(root, target)
    changed()
  }
  return {
    changed,
    dispose() {
      if (root && surfaces.get(root) === target) {
        surfaces.delete(root)
        changed()
      }
    },
  }
}

export function parseAnchor(value?: string): ContentAnchor | undefined {
  if (!value?.startsWith(prefix) || value.length > 500) return
  try {
    const a = JSON.parse(value.slice(prefix.length))
    if (typeof a?.epoch !== 'string' || !/^[\w-]{0,64}$/.test(a.epoch)) return
    if (a.kind === 'text') {
      if (!Number.isFinite(a.offset) || Math.abs(a.offset) > 48) return
      if (a.end !== undefined && !position(a.end)) return
      if (a.quote !== undefined && typeof a.quote !== 'string') return
    } else if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) return
    if (a.kind === 'board') {
      if (
        (a.id === undefined || (typeof a.id === 'string' && !!a.id)) &&
        Math.abs(a.x) <= 1e8 &&
        Math.abs(a.y) <= 1e8
      )
        return a
    } else if (a.kind === 'element') {
      if (typeof a.selector === 'string' && a.selector && typeof a.text === 'string' && a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1 &&
        (a.quote === undefined || typeof a.quote === 'string')) return a
    } else if (a.kind === 'text' || (a.kind === 'embed' && a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1)) {
      if (position(a.position)) return a
    }
  } catch {
    /* Plain text supplied by a client remains a quote. */
  }
}

export const selectionAnchor = (epoch: string, start: string, end: string, text: string) =>
  quoting(text, quote => ({ kind: 'text', epoch, position: start, end, offset: 0, quote }))
export const wordsAnchor = ({ place, quote: text }: ChosenWords) => quoting(text, quote => ({ kind: 'element', epoch: '', ...place, quote }))

function quoting(text: string, place: (quote: string) => ContentAnchor) {
  const excerptLength = 130
  const chars = Array.from(text.slice(0, 2 * (excerptLength + 1)))
  // The server accepts 500 UTF-16 units including escaped text and both Yjs references.
  for (let length = Math.min(chars.length, excerptLength); length > 0; length = Math.floor(length / 2)) {
    const quote = chars.slice(0, length).join('') + (chars.length > length ? '…' : '')
    const anchor = prefix + JSON.stringify(place(quote))
    if (parseAnchor(anchor)) return { anchor, quote }
  }
}

/** The place of one shape on a board. A comment on it opens under its lower left corner. */
export function shapeAnchor(epoch: string, id: string) {
  const anchor = prefix + JSON.stringify({ kind: 'board', epoch, id, x: 0, y: 1 })
  return parseAnchor(anchor) && anchor
}

export function resolveAnchor(root: Element, value: string, reveal = false): Marker | null | undefined {
  const view = anchorPoint(value)
  if (view) return { x: (innerWidth * view.x) / 100, y: (innerHeight * view.y) / 100 }
  const anchor = parseAnchor(value)
  if (anchor) return surfaces.get(root)?.resolve(anchor, reveal)
}

/** Null means the subject was deleted. Undefined means the renderer isn't ready or keeps no such anchor. */
export function locateAnchor(root: Element, value?: string): Marker | null | undefined {
  const anchor = parseAnchor(value)
  return anchor && surfaces.get(root)?.locate?.(anchor)
}

export function shadeAnchors(root: Element, values: (string | undefined)[], active?: string) {
  const parsed = values.map(parseAnchor).filter(anchor => !!anchor)
  surfaces.get(root)?.shade?.(parsed, parseAnchor(active))
}

/** The thread whose marked words are under this point. */
export function markedAt(places: Map<string, Marker | null | undefined>, x: number, y: number) {
  return [...places].find(([, marker]) => marker?.range && [...marker.range.getClientRects()]
    .some(box => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom))?.[0]
}

export function observeAnchors(root: Element, update: () => void) {
  let frame = 0
  const refresh = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      update()
    })
  }
  root.addEventListener(eventName, refresh)
  root.addEventListener('scroll', refresh, true)
  window.addEventListener('resize', refresh)
  update()
  return () => {
    cancelAnimationFrame(frame)
    root.removeEventListener(eventName, refresh)
    root.removeEventListener('scroll', refresh, true)
    window.removeEventListener('resize', refresh)
  }
}
