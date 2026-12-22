import { Extension, type Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state'
import { CellSelection, TableMap, addRowAfter, deleteRow, deleteTable, isInTable, selectedRect } from '@tiptap/pm/tables'
import { action } from '../action'
import { parseTable } from '../forms/model'

/** The cell the caret is in, when it is in an ordinary paragraph there. Lists and quotes keep their own keys. */
function cellAt(state: EditorState) {
  const { $from } = state.selection
  if ($from.depth < 4 || $from.parent.type.name !== 'paragraph' || !['tableCell', 'tableHeader'].includes($from.node(-1).type.name)) return
  return { ...selectedRect(state), first: $from.index(-1) === 0 }
}

/** Puts the caret in a cell of the table that starts at `start`, at its end. */
function into(editor: Editor, start: number, row: number, column: number) {
  const table = editor.state.doc.nodeAt(start - 1)!, map = TableMap.get(table)
  const at = start + map.map[row * map.width + column], cell = editor.state.doc.nodeAt(at)!
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(at + cell.nodeSize - 1), -1)).scrollIntoView())
}

/** Past the table, on a line that is made if there is none. */
function out(editor: Editor) {
  const { state } = editor, { table, tableStart } = selectedRect(state), end = tableStart - 1 + table.nodeSize
  const tr = state.tr
  if (!tr.doc.resolve(end).nodeAfter) tr.insert(end, state.schema.nodes.paragraph.create())
  editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(end), 1)).scrollIntoView())
}

/** Nothing typed and nothing put in. */
function empty(node: Node) {
  let found = !!node.textContent
  node.descendants(child => { if (child.isLeaf && !child.isText) found = true; return !found })
  return !found
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
/** Copied cells that arrive as plain text are handed on as a table, which the editor knows how to lay over cells. */
const asTable = (lines: string[][]) => '<table>' + lines.map(line => '<tr>' + Array.from({ length: Math.max(...lines.map(other => other.length)) },
  (_, column) => '<td><p>' + escape(line[column]?.trim() ?? '') + '</p></td>').join('') + '</tr>').join('') + '</table>'

export const TableKeys = Extension.create({
  name: 'tableKeys',
  // Ahead of the table's own keys, and of the split a new line would otherwise be.
  priority: 1000,
  addKeyboardShortcuts() {
    const { editor } = this
    return {
      Enter: () => {
        const here = cellAt(editor.state)
        if (!here) return false
        const { tableStart, map, left } = here
        action(editor, () => {
          if (here.bottom === map.height) addRowAfter(editor.state, editor.view.dispatch)
          into(editor, tableStart, here.bottom, left)
        })
        return true
      },
      Backspace: () => {
        const { state } = editor, { selection } = state
        if (!selection.empty || selection.$from.parentOffset) return false
        const here = cellAt(state)
        if (!here?.first) return false
        const { table, tableStart, top, left } = here
        if (empty(table)) return action(editor, () => deleteTable(editor.state, editor.view.dispatch)), true
        const row = table.child(top)
        if (left || !top || !empty(row)) return false
        action(editor, () => {
          deleteRow(editor.state, editor.view.dispatch)
          into(editor, tableStart, top - 1, 0)
        })
        return true
      },
      Escape: () => {
        if (!isInTable(editor.state) || editor.state.selection instanceof CellSelection) return false
        out(editor)
        return true
      },
    }
  },
  addProseMirrorPlugins() {
    const { editor } = this
    return [new Plugin({ props: { handlePaste: (view, event) => {
      const data = event.clipboardData, text = data?.getData('text/plain') ?? ''
      if (!view.editable || data?.getData('text/html') || !text.includes('\t') || view.state.selection.$from.parent.type.spec.code) return false
      const lines = parseTable(text)
      if (!isInTable(view.state) && lines.length < 2) return false
      action(editor, () => view.pasteHTML(asTable(lines)))
      return true
    } } })]
  },
})
