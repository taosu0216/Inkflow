import type { DragEvent } from 'react'
import type { ChainedCommands, Editor } from '@tiptap/core'
import type { Node, Schema } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { action } from '../action'

export const fresh = () => crypto.randomUUID().slice(0, 8)

/** Puts a block on an empty line, or after the block in use, with the caret in its first field. */
export const insertBlockNode = (make: (schema: Schema) => Node, caret = 2) => (chain: ChainedCommands) => chain.command(({ tr, state, dispatch }) => {
  const node = make(state.schema), { $from } = tr.selection
  const blank = $from.parent.type.name === 'paragraph' && !$from.parent.content.size && $from.node(-1).canReplaceWith($from.index(-1), $from.index(-1) + 1, node.type)
  const start = blank ? $from.before() : $from.after(1), end = blank ? $from.after() : start
  if (!dispatch) return true
  // A line stays below, for the words that come next.
  const last = tr.doc.resolve(end).nodeAfter === null
  tr.replaceWith(start, end, last ? [node, state.schema.nodes.paragraph.create()] : node)
  tr.setSelection(TextSelection.create(tr.doc, start + caret)).scrollIntoView()
  return true
})

/** The nearest node of a kind around the caret. */
export function around(state: EditorState, type: string) {
  const { $from } = state.selection
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.name === type) {
    return { node: $from.node(depth), at: $from.before(depth), depth, index: $from.index(depth - 1) }
  }
}

/** The fields of a block in reading order, with where the words of each begin and end. */
export function fieldsOf(block: Node, at: number) {
  const found: { node: Node; from: number; to: number }[] = []
  block.descendants((node, pos) => {
    if (!node.isTextblock) return true
    found.push({ node, from: at + pos + 2, to: at + pos + 2 + node.content.size })
    return false
  })
  return found
}

export const place = (tr: Transaction, pos: number, side: 1 | -1 = 1) => tr.setSelection(TextSelection.near(tr.doc.resolve(pos), side)).scrollIntoView()
export const moveCaret = (editor: Editor, pos: number, side: 1 | -1 = 1) => editor.commands.command(({ tr }) => { place(tr, pos, side); return true })

/** Tab and Shift-Tab between the fields of a block. False at either end. */
export function step(editor: Editor, block: Node, at: number, way: 1 | -1) {
  const fields = fieldsOf(block, at), head = editor.state.selection.from
  const here = fields.findIndex(field => head >= field.from && head <= field.to)
  const next = fields[here + way]
  return here >= 0 && !!next && moveCaret(editor, next.to, -1)
}

/** Out of a block. Esc goes to the words below. Finishing a block with Enter opens a new line. */
export function leave(editor: Editor, at: number, newLine = false) {
  return editor.commands.command(({ tr, state }) => {
    const end = at + tr.doc.nodeAt(at)!.nodeSize, next = tr.doc.resolve(end).nodeAfter
    const usable = next?.type.name === 'paragraph' && (!newLine || !next.content.size) || !newLine && next?.type.name === 'heading'
    if (!usable) tr.insert(end, state.schema.nodes.paragraph.create())
    place(tr, end + 1)
    return true
  })
}

/** An emptied block gives its place to the caret. */
export function removeBlock(editor: Editor, at: number) {
  action(editor, () => editor.commands.command(({ tr, state }) => {
    const end = at + tr.doc.nodeAt(at)!.nodeSize, next = tr.doc.resolve(end).nodeAfter
    if (next?.type.name === 'paragraph' && !next.content.size) tr.delete(at, end)
    else tr.replaceWith(at, end, state.schema.nodes.paragraph.create())
    place(tr, at + 1)
    return true
  }))
  return true
}

/** Files let go over a block go into it. The editor does not hear a drop inside a block that draws itself. */
export const takesFiles = (upload: ((files: File[], at?: number) => void) | undefined, at: () => number) => ({
  onDrop: (event: DragEvent) => {
    const files = [...event.dataTransfer.files]
    if (!files.length || !upload) return
    event.preventDefault()
    event.stopPropagation()
    upload(files, at())
  },
})

/** Pasted lines, without the bullets and numbers that came with them. Cells from a sheet stay apart. */
export const pastedLines = (text: string) => text.split(/\r?\n/)
  .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)、])\s+/, '').split('\t').map(cell => cell.trim()))
  .filter(cells => cells.some(Boolean))
