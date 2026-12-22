import { useLayoutEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { changed } from './merge'
import { action } from './action'

/** Writes what was typed into the block at this place, letter by letter, so what others type meanwhile stays. */
export function writeWords(editor: Editor, pos: number | undefined, next: string) {
  const { state } = editor, node = pos === undefined || editor.isDestroyed ? null : state.doc.nodeAt(pos)
  if (pos === undefined || !node?.type.contentMatch.matchType(state.schema.nodes.words)) return
  const words = node.firstChild, tr = state.tr
  if (words && node.childCount === 1) {
    const { from, to, text } = changed(node.textContent, next)
    tr.insertText(text, pos + 2 + from, pos + 2 + to)
  } else {
    // Never typed here, or two people started it at once. Either way it becomes one run of text.
    tr.replaceWith(pos + 1, pos + node.nodeSize - 1, state.schema.nodes.words.create(null, next ? state.schema.text(next) : null))
  }
  action(editor, () => editor.view.dispatch(tr))
}

/** A field bound to shared text. When someone else types, the caret stays with its own words. */
export function useLiveText<E extends HTMLInputElement | HTMLTextAreaElement>(value: string, write: (next: string) => void) {
  const field = useRef<E>(null), known = useRef(value)
  const [draft, show] = useState(value)
  useLayoutEffect(() => {
    if (value === known.current) return
    const element = field.current
    if (element && document.activeElement === element) {
      const { from, to, text } = changed(known.current, value)
      const move = (at: number) => at <= from ? at : at >= to ? at + text.length - (to - from) : from + text.length
      const start = move(element.selectionStart ?? 0), end = move(element.selectionEnd ?? 0)
      element.value = value
      element.setSelectionRange(start, end)
    }
    known.current = value
    show(value)
  }, [value])
  const change = (next: string) => {
    known.current = next
    show(next)
    write(next)
  }
  return [draft, change, field] as const
}
