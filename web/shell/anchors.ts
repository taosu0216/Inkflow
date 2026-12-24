import type { Point } from './geometry'
import { anchorPoint } from './geometry'

export type ContentAnchor = { epoch: string } & (
  | { kind: 'text'; position: string; offset: number; end?: string; quote?: string }
  | ({ kind: 'embed'; position: string } & Point)
  /** Part of a document: from a height inside one block to a height inside a later one, across part of the column. */
  | ({ kind: 'area'; position: string; end: string; covers?: string } & Point & Size)
  /** With a size it is a frame drawn on the board. */
  | ({ kind: 'board'; id?: string; covers?: string } & Point & Partial<Size>)
  /** A place inside one element of a web page. The text tells a moved element from a different one. */
  | ({ kind: 'element'; selector: string; text: string; quote?: string; /** The words inside a frame drawn on the page. */ covers?: string } & Point & Partial<Size>)
)
type Size = { w: number; h: number }
export type Marker = Point & { /** The whole of what was pointed at or framed. */ box?: Edge; insets?: { top: number; bottom: number }; range?: Range; above?: number; below?: number; foot?: Point }
export type AnchorHost = {
  // Missing content is different from a marker that is simply scrolled out of view.
  resolve(anchor: ContentAnchor, reveal: boolean): Marker | null | undefined
  /** Position regardless of scrolling, for notes that sit beside the content. */
  locate?(anchor: ContentAnchor): Marker | null | undefined
  /** A web page shades its own words, because nothing outside its frame can. */
  shade?(anchors: ContentAnchor[], active?: ContentAnchor): void
  /** What a comment made at this point, or on this frame, would be about. */
  pick?(from: Point, to?: Point): Picked | undefined
  /** A web page finds this out itself, because nothing outside its frame hears the pointer. */
  picking?(on: Picking): void
}
/** `held`: only while the Option or Alt key is held. */
export type Picking = 'off' | 'held' | 'on'
export type Picked = { anchor: string; quote: string; label: string; box: Edge }

export type Edge = { left: number; right: number; top: number; bottom: number }
/** Words chosen inside a web page, and where they stand on the screen. */
export type ChosenWords = { place: { selector: string; text: string } & Point; quote: string; start: Edge; end: Edge; frame: Edge; clear?: () => void }
export const wordsEvent = 'inkflow:words'
/** A press inside a web page: on the words of a discussion, named by elementKey, or on nothing that is discussed. */
export const threadEvent = 'inkflow:thread'
/** What the pointer does in a web page while a place for a comment is being chosen. */
export const pickEvent = 'inkflow:pick'
export type PickDetail = { over?: Edge; framing?: boolean; picked?: Picked }
export const elementKey = ({ selector, text, x, y, quote, w, h }: Extract<ContentAnchor, { kind: 'element' }>) => JSON.stringify([selector, text, x, y, ...quote ? [quote] : [], ...w === undefined ? [] : [w, h]])

const prefix = 'ink:1:'
const position = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9+/]{1,120}={0,2}$/.test(value)
const surfaces = new WeakMap<Element, AnchorHost>()
const eventName = 'inkflow:marker-layout'

export function registerAnchors(node: Element, target: AnchorHost) {
  const root = node.closest('.if-surface')
  const changed = () => root?.dispatchEvent(new Event(eventName))
  if (root) {
    surfaces.set(root, target)
    target.picking?.(pickingOn(root))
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

const pickingOn = (root: Element) => (root.getAttribute('data-picking') ?? 'off') as Picking
/** Kept on the element as well, for a page that is loaded again meanwhile. */
export function setPicking(root: Element, on: Picking) {
  if (on === 'off') root.removeAttribute('data-picking')
  else root.setAttribute('data-picking', on)
  surfaces.get(root)?.picking?.(on)
}
export const pickAt = (root: Element, from: Point, to?: Point) => surfaces.get(root)?.pick?.(from, to)

const share = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1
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
    if (a.covers !== undefined && typeof a.covers !== 'string') return
    if ((a.w === undefined) !== (a.h === undefined)) return
    if (a.kind === 'area') {
      if (position(a.position) && position(a.end) && [a.x, a.y, a.w, a.h].every(share)) return a
    } else if (a.kind === 'board') {
      if (a.w !== undefined && !(a.w > 0 && a.h > 0 && a.w <= 1e8 && a.h <= 1e8)) return
      if (
        (a.id === undefined || (typeof a.id === 'string' && !!a.id)) &&
        Math.abs(a.x) <= 1e8 &&
        Math.abs(a.y) <= 1e8
      )
        return a
    } else if (a.kind === 'element') {
      if (typeof a.selector === 'string' && a.selector && typeof a.text === 'string' && a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1 &&
        (a.quote === undefined || typeof a.quote === 'string') && (a.w === undefined || share(a.w) && share(a.h))) return a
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

/** The same for a place without words of its own. What it covers is only a help to the reader, so it gives way first. */
export function placeAnchor(place: ContentAnchor, covers = '') {
  const found = covers && quoting(covers, text => ({ ...place, covers: text }) as ContentAnchor)
  if (found) return { anchor: found.anchor, quote: found.quote }
  const anchor = prefix + JSON.stringify(place)
  if (parseAnchor(anchor)) return { anchor, quote: '' }
}

/** What a comment is about, for a line above it. */
export function subjectOf(value?: string) {
  const anchor = parseAnchor(value)
  if (!anchor) return
  if (anchor.kind === 'text') return { words: anchor.quote, label: '一段文字' }
  if (anchor.kind === 'element') return { words: anchor.quote || anchor.covers || anchor.text, label: anchor.w === undefined ? '页面上的一处' : '页面上的一块' }
  if (anchor.kind === 'area') return { words: anchor.covers, label: anchor.x === 0 && anchor.y === 0 && anchor.w === 1 && anchor.h === 1 ? '选中的内容' : '框选的区域' }
  return anchor.kind === 'board' ? { words: anchor.covers, label: anchor.id ? '图形' : anchor.w === undefined ? '白板上的一处' : '框选的区域' } : { words: undefined, label: '交互块' }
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
