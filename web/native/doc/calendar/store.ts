import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { calendarLimits, type CalendarItem, type Span, type Who } from '../../../../src/calendar'
import { action } from '../action'
import { newName } from './insert'

/** Fields to change. A field set to null is removed. */
export type Patch = { text?: string; date?: string; end?: string | null; start?: string | null; finish?: string | null; done?: boolean; who?: Who | null }
export type Store = ReturnType<typeof calendarStore>

/** Every change is one transaction, so one undo takes back one thing. */
export function calendarStore(editor: Editor, getPos: () => number | undefined) {
  function change(build: (tr: Transaction, at: number, calendar: Node) => void) {
    const at = getPos()
    if (at === undefined || !editor.isEditable) return
    const calendar = editor.state.doc.nodeAt(at)
    if (calendar?.type.name !== 'calendar') return
    const tr = editor.state.tr
    build(tr, at, calendar)
    if (tr.docChanged) action(editor, () => editor.view.dispatch(tr))
  }
  /** Peers may have moved or removed the item since it was drawn. Look it up again by name. */
  function item(id: string, build: (tr: Transaction, at: number, node: Node) => void) {
    change((tr, at, calendar) => calendar.forEach((node, offset) => { if (node.attrs.id === id) build(tr, at + 1 + offset, node) }))
  }
  return {
    add(values: Omit<CalendarItem, 'id'>) {
      const id = newName()
      change((tr, at, calendar) => {
        if (calendar.childCount >= calendarLimits.items) return
        tr.insert(at + calendar.nodeSize - 1, editor.schema.nodes.calendarItem.create({ ...values, id, ...values.who && { since: Date.now() } }))
      })
      return id
    },
    patch(id: string, values: Patch) {
      item(id, (tr, at, node) => {
        const reassigned = values.who && (values.who.name !== node.attrs.who?.name || values.who.id !== node.attrs.who?.id)
        const next = { ...node.attrs, ...values, ...reassigned && { since: Date.now() } }
        if (JSON.stringify(next) !== JSON.stringify(node.attrs)) tr.setNodeMarkup(at, undefined, next)
      })
    },
    remove(id: string) { item(id, (tr, at, node) => tr.delete(at, at + node.nodeSize)) },
    span(span: Span) { change((tr, at, calendar) => { if (calendar.attrs.span !== span) tr.setNodeMarkup(at, undefined, { ...calendar.attrs, span }) }) },
    /** The whole block gives way to an empty line. */
    drop() {
      change((tr, at, calendar) => {
        tr.replaceWith(at, at + calendar.nodeSize, editor.schema.nodes.paragraph.create())
        tr.setSelection(TextSelection.create(tr.doc, at + 1))
      })
      // At once, so that the next key typed is not lost.
      editor.view.focus()
    },
  }
}
