import type { Editor } from '@tiptap/core'
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { placeAnchor, registerAnchors, selectionAnchor, shapeAnchor, type ContentAnchor, type Edge, type Marker, type Picked } from '../shell/anchors'
import { unfoldAll } from './doc/folding'
import { anchorAt, bounds, fromScreen, toScreen, type Point, type View } from './geometry'
import type { BoardShape } from './model'
import { isReviewType } from '../../src/review'

function reference(position: Y.RelativePosition) {
  return btoa(String.fromCharCode(...Y.encodeRelativePosition(position)))
}

function visible(box: DOMRect, point: Point) {
  return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom
}

// Native DOM selections also work in a comment-only, non-editable ProseMirror view.
export function selectedText(editor: Editor, epoch: string, range: Range) {
  const binding = ySyncPluginKey.getState(editor.state)?.binding
  if (!binding || editor.isDestroyed) return
  const view = editor.view
  if (!view.dom.contains(range.commonAncestorContainer)) return
  const { doc } = editor.state
  const from = view.posAtDOM(range.startContainer, range.startOffset, 1)
  const to = view.posAtDOM(range.endContainer, range.endOffset, -1)
  if (from < 0 || from >= to || to > doc.content.size) return
  const text = doc.textBetween(from, to, ' ', node => node.type.name === 'choice' ? node.attrs.answer || '待选择' : '').trim()
  if (!text) return
  let first: number | undefined, last: number | undefined
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isText) {
      first ??= Math.max(from, pos)
      last = Math.min(to, pos + node.nodeSize)
    }
  })
  if (first === undefined || last === undefined) return
  // These positions belong to the character immediately to their left. Anchor
  // inside both ends of the quote, so edits just before it do not move its start.
  const at = (pos: number) => reference(absolutePositionToRelativePosition(pos, binding.type, binding.mapping))
  return selectionAnchor(epoch, at(first + 1), at(last), text)
}

export function documentAnchors(editor: Editor, epoch: string) {
  const view = editor.view
  const page = view.dom.closest<HTMLElement>('.ink-page')
  if (!page) return
  type Block = { at: number; size: number; atom: boolean; box: DOMRect }
  const blockAt = (at: number): Block | undefined => {
    const node = view.state.doc.nodeAt(at), own = node && view.nodeDOM(at)
    // The only line of a cell stands for the whole cell.
    const dom = own instanceof Element && own.parentElement?.matches('td,th') && own.parentElement.childElementCount === 1 ? own.parentElement : own
    // The editor's own node can be a wrapper that takes no room.
    const box = dom instanceof Element ? dom.getBoundingClientRect() : undefined
    return node && box?.width && box.height ? { at, size: node.nodeSize, atom: node.isAtom, box } : undefined
  }
  /** Every paragraph, heading, cell line, picture or card, in the order they are read. */
  function blocks() {
    const found: Block[] = []
    view.state.doc.descendants((node, at) => {
      if (node.isInline) return false
      if (!node.isTextblock && !node.isAtom) return
      const block = blockAt(at)
      if (block) found.push(block)
      return false
    })
    return found
  }
  const share = (value: number, size: number) => Math.round(Math.max(0, Math.min(1, size ? value / size : 0)) * 1e4) / 1e4
  /** A part of the width, so a narrower screen still marks the same part. */
  const column = (first: Block, last: Block) => { const left = Math.min(first.box.left, last.box.left); return { left, width: Math.max(first.box.right, last.box.right) - left } }
  function named({ attrs, type }: { attrs: Record<string, unknown>; type: { name: string } }) {
    try {
      const { title, question, claim, alt, name } = isReviewType(type.name) ? JSON.parse(String(attrs.data)) : attrs
      return String(title ?? question ?? claim ?? alt ?? name ?? attrs.label ?? '')
    } catch { return '' }
  }
  function framed(first: Block, last: Block, area: Edge): string | undefined {
    const binding = ySyncPluginKey.getState(editor.state)?.binding, across = column(first, last)
    if (!binding) return
    const at = ({ at }: Block) => reference(absolutePositionToRelativePosition(at, binding.type, binding.mapping))
    const covers = view.state.doc.textBetween(Math.min(first.at, last.at), Math.max(first.at + first.size, last.at + last.size), ' ', named).replace(/\s+/g, ' ').trim()
    const x = share(area.left - across.left, across.width)
    const made = placeAnchor({ kind: 'area', epoch, position: at(first), end: at(last), x, w: Math.round((share(area.right - across.left, across.width) - x) * 1e4) / 1e4,
      y: share(area.top - first.box.top, first.box.height), h: share(area.bottom - last.box.top, last.box.height) }, covers)
    // What cannot be found again now will not be found later.
    return made && locate(JSON.parse(made.anchor.slice(6))) ? JSON.stringify(made) : undefined
  }
  const result = (made: string | undefined, label: string, box: Edge): Picked | undefined => made ? { ...JSON.parse(made), label, box } : undefined
  function pick(from: Point, to?: Point): Picked | undefined {
    if (editor.isDestroyed) return
    if (to) {
      const area = { left: Math.min(from.x, to.x), right: Math.max(from.x, to.x), top: Math.min(from.y, to.y), bottom: Math.max(from.y, to.y) }
      const under = blocks().filter(({ box }) => box.left < area.right && box.right > area.left && box.top < area.bottom && box.bottom > area.top)
      // The one that starts highest and the one that ends lowest hold the two edges.
      const first = under.reduce<Block | undefined>((a, b) => a && a.box.top <= b.box.top ? a : b, undefined), last = under.reduce<Block | undefined>((a, b) => a && a.box.bottom > b.box.bottom ? a : b, undefined)
      return first && last && result(framed(first, last, area), '框选的区域', area)
    }
    const block = blocks().find(({ box }) => from.x >= box.left && from.x <= box.right && from.y >= box.top && from.y <= box.bottom)
    if (!block) return
    const { left, right, top, bottom } = block.box, box = { left, right, top, bottom }
    if (!block.atom) {
      const range = document.createRange(), dom = view.nodeDOM(block.at) as Element
      range.selectNodeContents(dom)
      const chosen = selectedText(editor, epoch, range)
      const seen = chosen && locate(JSON.parse(chosen.anchor.slice(6)))?.range?.getBoundingClientRect()
      // A diagram keeps its words out of sight, so it is marked as a whole.
      if (chosen && seen?.height) return { ...chosen, label: '这一段', box }
    }
    return result(framed(block, block, box), '选中的内容', box)
  }
  function locate(anchor: ContentAnchor): Marker | null | undefined {
    if (anchor.kind === 'board' || anchor.kind === 'element' || anchor.epoch !== epoch) return null
    const binding = ySyncPluginKey.getState(editor.state)?.binding
    if (!binding || editor.isDestroyed) return
    try {
      const decode = (value: string) => {
        const relative = Y.decodeRelativePosition(Uint8Array.from(atob(value), c => c.charCodeAt(0)))
        if (!relative.item && !relative.type) return null
        const absolute = Y.createAbsolutePositionFromRelativePosition(relative, binding.doc)
        if (!absolute) return null
        // A deleted character otherwise resolves to the gap beside the surviving text.
        if (reference(Y.createRelativePositionFromTypeIndex(absolute.type, absolute.index, relative.assoc)) !== value)
          return null
        const pos = relativePositionToAbsolutePosition(binding.doc, binding.type, relative, binding.mapping)
        return pos != null && pos >= 0 && pos <= editor.state.doc.content.size ? pos : null
      }
      const start = decode(anchor.position)
      const end = anchor.kind !== 'embed' && anchor.end ? decode(anchor.end) : null
      const pos = start ?? end
      if (pos === null) return null
      let point: Marker
      if (anchor.kind === 'area') {
        // Either end can be deleted. What is left still says where it was.
        const first = blockAt(start ?? end!), last = blockAt(end ?? start!)
        if (!first || !last) return view.state.doc.nodeAt(pos) ? undefined : null
        const across = column(first, last), left = across.left + across.width * anchor.x, top = first.box.top + first.box.height * anchor.y
        const box = { left, right: left + across.width * anchor.w, top, bottom: Math.max(top + 8, last.box.top + last.box.height * anchor.h) }
        return { x: box.right, y: box.top, box, above: box.top, below: box.bottom, foot: { x: box.left, y: box.bottom } }
      }
      if (anchor.kind === 'embed') {
        const node = view.nodeDOM(pos)
        const area = node instanceof Element && (node.querySelector('.ink-embed iframe') ?? node.querySelector('.ink-review'))
        if (!area) return null
        const box = area.getBoundingClientRect()
        point = { x: box.left + box.width * anchor.x, y: box.top + box.height * anchor.y }
      } else {
        const rect = view.coordsAtPos(pos, -1)
        // Text inside a folded section exists, but has no place on the page.
        if (!rect.top && !rect.bottom) return
        point = {
          x: Math.max(16, Math.min(innerWidth - 16, rect.left + anchor.offset)),
          y: (rect.top + rect.bottom) / 2,
        }
        if (start && end && end >= start) {
          const from = view.domAtPos(start - 1, 1)
          const to = view.domAtPos(end, -1)
          const range = document.createRange()
          range.setStart(from.node, from.offset)
          range.setEnd(to.node, to.offset)
          point.range = range
        }
      }
      return point
    } catch {
      return null
    }
  }
  const { changed, dispose } = registerAnchors(page, {
    locate, pick,
    resolve(anchor, reveal) {
      let point = locate(anchor)
      if (reveal && point === undefined && unfoldAll(view)) point = locate(anchor)
      if (!point) return point
      const box = page.getBoundingClientRect()
      if (reveal) {
        const previous = page.scrollTop
        page.scrollTop += point.y - box.top - box.height * 0.44
        point.y -= page.scrollTop - previous
      }
      // The way back to the comment sits above the tools at the bottom of the page.
      const tools = page.parentElement?.querySelector('.ink-float')
      point.insets = { top: 18, bottom: tools ? innerHeight - tools.getBoundingClientRect().top + 8 : 18 }
      if (point.box ? point.box.bottom > box.top && point.box.top < box.bottom : visible(box, point)) return point
    },
  })
  const observer = new ResizeObserver(changed)
  observer.observe(view.dom)
  editor.on('transaction', changed)
  return () => {
    observer.disconnect()
    editor.off('transaction', changed)
    dispose()
  }
}

export function boardAnchors(
  node: HTMLElement,
  epoch: string,
  shapes: BoardShape[],
  view: View,
  setView: (view: View) => void,
  area?: { center: Point; top: number; bottom: number },
) {
  const placed = (from: Point, to: Point): Edge => {
    const { left, top } = node.getBoundingClientRect(), a = toScreen(from, view), b = toScreen(to, view)
    return { left: left + a.x, top: top + a.y, right: left + b.x, bottom: top + b.y }
  }
  return registerAnchors(node, {
    pick(from, to) {
      const { left, top } = node.getBoundingClientRect(), world = (point: Point) => fromScreen({ x: point.x - left, y: point.y - top }, view)
      const a = world(from), b = to && world(to), round = (value: number) => Math.round(value * 10) / 10
      if (b) {
        const x = round(Math.min(a.x, b.x)), y = round(Math.min(a.y, b.y)), w = round(Math.abs(a.x - b.x)), h = round(Math.abs(a.y - b.y))
        const inside = shapes.filter(shape => { const box = bounds([shape]), cx = box.x + box.w / 2, cy = box.y + box.h / 2; return shape.text && cx >= x && cx <= x + w && cy >= y && cy <= y + h })
        const made = placeAnchor({ kind: 'board', epoch, x, y, w, h }, inside.map(shape => shape.text).join(' ').replace(/\s+/g, ' ').trim())
        return made && { ...made, label: '框选的区域', box: placed({ x, y }, { x: x + w, y: y + h }) }
      }
      // The line itself is hit, not the empty middle of the box around it.
      const id = document.elementFromPoint(from.x, from.y)?.closest('[data-shape]')?.getAttribute('data-shape') ?? anchorAt(shapes, a)
      const shape = shapes.find(item => item.id === id)
      if (shape) {
        const anchor = shapeAnchor(epoch, shape.id), box = bounds([shape])
        return anchor ? { anchor, quote: (shape.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 130), label: '这个图形', box: placed(box, { x: box.x + box.w, y: box.y + box.h }) } : undefined
      }
      const made = placeAnchor({ kind: 'board', epoch, x: round(a.x), y: round(a.y) })
      return made && { ...made, label: '白板上的这一处', box: { left: from.x, right: from.x, top: from.y, bottom: from.y } }
    },
    resolve(anchor, reveal) {
      if (anchor.kind !== 'board' || anchor.epoch !== epoch) return null
      let world: Point = anchor
      if (anchor.id) {
        const shape = shapes.find((s) => s.id === anchor.id)
        if (!shape) return null
        const box = bounds([shape])
        world = { x: box.x + anchor.x * box.w, y: box.y + anchor.y * box.h }
      }
      const box = node.getBoundingClientRect()
      // A frame is looked at by its middle, and spoken of by its corner.
      const framed = !anchor.id && anchor.w !== undefined && anchor.h !== undefined ? placed(world, { x: world.x + anchor.w, y: world.y + anchor.h }) : undefined
      const local = framed ? { x: (framed.left + framed.right) / 2 - box.left, y: (framed.top + framed.bottom) / 2 - box.top } : toScreen(world, view)
      const point: Marker = { x: box.left + local.x, y: box.top + local.y, insets: area }
      if (framed) Object.assign(point, { x: framed.right, y: framed.top, box: framed, above: framed.top, below: framed.bottom, foot: { x: framed.left, y: framed.bottom } })
      if (reveal) {
        const { x, y } = area?.center ?? { x: box.width / 2, y: box.height / 2 }
        setView({ ...view, x: view.x + x - local.x, y: view.y + y - local.y })
        return { x: box.left + x, y: box.top + y, insets: area }
      }
      if (point.box ? point.box.right > box.left && point.box.left < box.right && point.box.bottom > box.top && point.box.top < box.bottom : visible(box, point)) return point
    },
  }).dispose
}
