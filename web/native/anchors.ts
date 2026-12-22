import type { Editor } from '@tiptap/core'
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { registerAnchors, selectionAnchor, type ContentAnchor, type Marker } from '../shell/anchors'
import { unfoldAll } from './doc/folding'
import { bounds, fromScreen, toScreen, type Point, type View } from './geometry'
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
      const end = anchor.kind === 'text' && anchor.end ? decode(anchor.end) : null
      const pos = start ?? end
      if (pos === null) return null
      let point: Marker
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
    capture({ x, y }) {
      const binding = ySyncPluginKey.getState(editor.state)?.binding
      const target = document.elementFromPoint(x, y)
      if (!binding || !target || !page.contains(target)) return
      const area = target.closest('.ink-review') ?? (target.matches('iframe') ? target : null)
      if (area) {
        const box = area.getBoundingClientRect()
        let position = ''
        editor.state.doc.forEach((node, pos, index) => {
          if ((node.type.name === 'embed' || isReviewType(node.type.name)) && view.nodeDOM(pos)?.contains(target)) {
            position = reference(Y.createRelativePositionFromTypeIndex(binding.type, index))
          }
        })
        if (position)
          return { kind: 'embed', epoch, position, x: (x - box.left) / box.width, y: (y - box.top) / box.height }
      }
      const hit = view.posAtCoords({ left: x, top: y })
      let cursor = hit && editor.state.doc.resolve(hit.pos)
      // A checkbox, list bullet or page margin doesn't itself have a text position.
      if (!cursor?.parent.isTextblock) {
        const box = view.dom.getBoundingClientRect()
        const line = view.posAtCoords({ left: box.left + box.width / 2, top: y })
        if (!line) return
        const block = editor.state.doc.resolve(line.pos)
        if (!block.parent.isTextblock) return
        cursor = editor.state.doc.resolve(x < box.left + box.width / 2 ? block.start() : block.end())
      }
      let pos = cursor.pos
      let caret = view.coordsAtPos(pos, -1)
      // Tiptap attaches a position to the preceding character, even across a soft wrap.
      if ((!cursor.parentOffset || y > caret.bottom + 10) && pos < cursor.end()) {
        caret = view.coordsAtPos(++pos, -1)
      }
      if (y < caret.top - 10 || y > caret.bottom + 10) return
      const relative = absolutePositionToRelativePosition(pos, binding.type, binding.mapping)
      const offset = Math.max(-48, Math.min(48, x - caret.left))
      if (relative.item || relative.type) return { kind: 'text', epoch, position: reference(relative), offset }
    },
    locate,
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
      if (visible(box, point)) return point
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
  return registerAnchors(node, {
    capture(point) {
      const box = node.getBoundingClientRect()
      if (!visible(box, point)) return
      const world = fromScreen({ x: point.x - box.left, y: point.y - box.top }, view)
      const id = document.elementFromPoint(point.x, point.y)?.closest('[data-shape]')?.getAttribute('data-shape')
      const shape = shapes.find((s) => s.id === id)
      // Leave room for the epoch and coordinates within the 500-character comment field.
      if (!shape || JSON.stringify(shape.id).length > 300) return { kind: 'board', epoch, ...world }
      const area = bounds([shape])
      return {
        kind: 'board',
        epoch,
        id: shape.id,
        x: area.w ? (world.x - area.x) / area.w : 0,
        y: area.h ? (world.y - area.y) / area.h : 0,
      }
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
      const local = toScreen(world, view)
      const point = { x: box.left + local.x, y: box.top + local.y, insets: area }
      if (reveal) {
        const { x, y } = area?.center ?? { x: box.width / 2, y: box.height / 2 }
        setView({ ...view, x: view.x + x - local.x, y: view.y + y - local.y })
        return { x: box.left + x, y: box.top + y, insets: area }
      }
      if (visible(box, point)) return point
    },
  }).dispose
}
