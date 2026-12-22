import type { ChainedCommands } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { dayText } from '../days.ts'

export const newName = () => crypto.randomUUID().slice(0, 8)
/** A calendar just added from the menu opens a line to type on today. */
export const fresh = { id: '' }

/** Takes the place of an empty line, or follows the block in use. The caret waits after it. */
export const insertCalendar = (chain: ChainedCommands) => chain.command(({ tr, state, dispatch }) => {
  const { calendar, paragraph } = state.schema.nodes
  const node = calendar.create({ id: fresh.id = newName(), span: 'week', from: dayText(new Date()) })
  const { $from } = tr.selection, blank = $from.parent.type.name === 'paragraph' && !$from.parent.content.size && $from.node(-1).canReplaceWith($from.index(-1), $from.index(-1) + 1, calendar)
  const start = blank ? $from.before() : $from.after(1), end = blank ? $from.after() : start
  if (!dispatch) return true
  const last = tr.doc.resolve(end).nodeAfter === null
  tr.replaceWith(start, end, last ? [node, paragraph.create()] : node)
  tr.setSelection(TextSelection.near(tr.doc.resolve(start + node.nodeSize), 1)).scrollIntoView()
  return true
})
