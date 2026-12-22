import { ReactNodeViewRenderer } from '@tiptap/react'
import { NodeSelection, Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { CalendarView } from './Calendar'
import { newName } from './insert'
import { CalendarItemNode, CalendarNode } from './nodes'
import './calendar.css'

/** A pasted or copied calendar is another one, so it and its todos get names of their own. */
function names(transactions: readonly Transaction[], _: EditorState, state: EditorState) {
  // A change from someone else was already named on their side.
  if (!transactions.some(tr => tr.docChanged && !tr.getMeta(ySyncPluginKey)?.isChangeOrigin)) return null
  const tr = state.tr, calendars = new Set<string>(), seen = new Set<string>()
  state.doc.descendants((node, at) => {
    if (node.type.name !== 'calendar') return !node.isTextblock
    if (!node.attrs.id || calendars.has(node.attrs.id)) tr.setNodeAttribute(at, 'id', newName())
    else calendars.add(node.attrs.id)
    node.forEach((item, offset) => {
      if (!item.attrs.id || seen.has(item.attrs.id)) tr.setNodeAttribute(at + 1 + offset, 'id', newName())
      else seen.add(item.attrs.id)
    })
    return false
  })
  return tr.docChanged ? tr : null
}

const RichCalendar = CalendarNode.extend({
  // Everything pressed or typed inside belongs to the calendar. Carrying a block over it is still the editor's.
  addNodeView: () => ReactNodeViewRenderer(CalendarView, { stopEvent: ({ event }) => !/^(drag|drop)/.test(event.type), ignoreMutation: () => true }),
  addProseMirrorPlugins: () => [new Plugin({ appendTransaction: names })],
  addKeyboardShortcuts() {
    return {
      // With the whole block chosen, Enter goes inside.
      Enter: () => {
        const { selection } = this.editor.state
        if (!(selection instanceof NodeSelection) || selection.node.type !== this.type) return false
        const cell = (this.editor.view.nodeDOM(selection.from) as HTMLElement).querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]')
        cell?.focus()
        return !!cell
      },
    }
  },
})

export const calendarNodes = [CalendarItemNode, RichCalendar]
