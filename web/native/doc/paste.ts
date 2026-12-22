import type { EditorView } from '@tiptap/pm/view'

const marker = /^\s*(?:[-*+]\s+(?:\[[ xX]?\]\s+)?|\d+[.)、]\s*|\[[ xX]?\]\s+|[•·]\s*)/

/** Several lines pasted into a to-do or a list are several of them, one each. */
export function pasteLines(view: EditorView, text: string) {
  const { $from } = view.state.selection
  if ($from.depth < 2 || !['listItem', 'taskItem'].includes($from.node(-1).type.name)) return false
  const lines = text.split(/\r?\n/).map(line => line.replace(marker, '').trim()).filter(Boolean)
  if (lines.length < 2) return false
  const tr = view.state.tr
  lines.forEach((line, index) => {
    if (index) {
      tr.split(tr.selection.from, 2)
      const at = tr.selection.$from.before(-1), item = tr.doc.nodeAt(at)!
      if (item.type.name === 'taskItem') tr.setNodeMarkup(at, undefined, { checked: false })
    }
    tr.insertText(line)
  })
  view.dispatch(tr.scrollIntoView())
  return true
}
