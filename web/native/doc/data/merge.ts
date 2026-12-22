import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { fieldChanges } from '../../../../src/native'
import { same, shapes, type Block, type Edit } from './shapes'

/* A data block is stored as one value, so of two changes made at once only one survives in it.
 * Each change is therefore also noted by place in a shared map. When a note arrives from someone else,
 * or comes back through undo, and its place still holds what its author saw, the change is made again. */

const collaboration = (view: EditorView) => {
  const doc: Y.Doc | undefined = ySyncPluginKey.getState(view.state)?.doc
  return doc && { doc, notes: fieldChanges(doc) as Y.Map<Edit>, history: yUndoPluginKey.getState(view.state)?.undoManager as Y.UndoManager | undefined }
}

const parsed = (node: Node) => { try { return JSON.parse(node.attrs.data) as Block } catch { return undefined } }

/** Changes a block, field by field. `change` sees what the block holds now, not what was on screen a moment ago. */
export function editBlock<T extends Block>(editor: Editor, pos: number, change: (block: T) => T) {
  const node = editor.state.doc.nodeAt(pos), shape = node && shapes[node.type.name], old = node && parsed(node) as T | undefined
  if (!shape || !old || !editor.isEditable) return
  const next = change(old), edits = shape.diff(old, next)
  if (!edits.length) return
  const shared = collaboration(editor.view), id = (old as { id?: string }).id
  if (shared && id) {
    shared.history?.addToScope(shared.notes)
    // The same origin as the text, so one undo takes back both.
    shared.doc.transact(() => edits.forEach(edit => shared.notes.set(JSON.stringify([id, ...edit.path]), edit)), ySyncPluginKey)
  }
  editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'data', JSON.stringify(next)))
}

function replay(view: EditorView, changes: { id: string; edit: Edit }[]) {
  const tr = view.state.tr
  view.state.doc.descendants((node, pos) => {
    const shape = shapes[node.type.name]
    let block = shape && parsed(node)
    if (!block) return !node.isTextblock
    const before = block
    for (const { id, edit } of changes) if ((block as { id?: string }).id === id) block = shape.apply(block!, edit) ?? block
    if (block !== before) tr.setNodeAttribute(pos, 'data', JSON.stringify(block))
    return false
  })
  // It only completes someone's change, so it is not a step of its own to undo.
  if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false))
}

export const mergeFields = () => new Plugin({
  view(view) {
    const shared = collaboration(view)
    if (!shared) return {}
    const heard = (event: Y.YMapEvent<Edit>, transaction: Y.Transaction) => {
      const undoing = transaction.origin === collaboration(view)?.history
      if (transaction.local && !undoing || !view.editable) return
      const changes = [...event.changes.keys].flatMap(([key, { oldValue }]) => {
        const now = shared.notes.get(key), before = oldValue as Edit | undefined
        const [id, ...path] = JSON.parse(key) as [string, ...Edit['path']]
        if (!undoing) return now ? [{ id, edit: now }] : []
        // Undo walks back to the note before, redo forward to the one after.
        const from = before ? before.now : now!.was, to = now ? now.now : before!.was
        return same(from, to) ? [] : [{ id, edit: { path, was: from, now: to, after: (now ?? before)!.after } }]
      })
      // The editor takes in the text of the same change first.
      queueMicrotask(() => { if (!view.isDestroyed) replay(view, changes) })
    }
    shared.notes.observe(heard)
    return { destroy: () => shared.notes.unobserve(heard) }
  },
})
