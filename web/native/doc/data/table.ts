import { Extension, type Editor } from '@tiptap/core'
import type { Node, NodeType, Slice } from '@tiptap/pm/model'
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state'
import { CellSelection, TableMap, __pastedCells as pastedCells, addRowAfter, deleteRow, deleteTable, fixTablesKey, isInTable, selectedRect } from '@tiptap/pm/tables'
import { action } from '../action'
import { parseTable } from '../forms/model'
import { awarenessOf } from './cells'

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

/** Rows with fewer cells than their table is wide, and whether anything else is wrong with a table. */
function uneven(doc: Node) {
  const rows: { end: number; missing: number; cell: NodeType }[] = []
  let other = false
  doc.descendants((table, pos) => {
    if (table.type.spec.tableRole !== 'table') return
    for (const problem of TableMap.get(table).problems ?? []) {
      if (problem.type !== 'missing') { other = true; continue }
      let end = pos + 1
      for (let row = 0; row <= problem.row; row++) end += table.child(row).nodeSize
      rows.push({ end: end - 1, missing: problem.n, cell: table.child(problem.row).lastChild?.type ?? doc.type.schema.nodes.tableCell })
    }
  })
  return { rows, other }
}

/** Two people may add a row and a column at the same moment, which leaves a row short. The table's own repair would
 * run for both of them and push words into other columns. Cells are added at the ends of short rows instead, by the
 * first person who can edit. The others only step in if it is still not done. */
function evenRows(editor: Editor) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return new Plugin({
    filterTransaction: (tr, state) => !tr.getMeta(fixTablesKey) || uneven(state.doc).other,
    view: view => {
      const awareness = awarenessOf(editor)
      const repair = () => {
        timer = undefined
        const tr = view.state.tr.setMeta('addToHistory', false)
        for (const row of uneven(view.state.doc).rows.reverse()) tr.insert(row.end, Array.from({ length: row.missing }, () => row.cell.createAndFill()!))
        if (view.editable && tr.docChanged) view.dispatch(tr)
      }
      return {
        update: () => {
          if (awareness && awareness.getLocalState()?.editing !== view.editable) awareness.setLocalStateField('editing', view.editable)
          if (timer !== undefined || !view.editable || !uneven(view.state.doc).rows.length) return
          const ahead = awareness ? [...awareness.getStates()].filter(([id, state]) => id < awareness.clientID && state.editing).length : 0
          timer = setTimeout(repair, 100 + ahead * 1200)
        },
        destroy: () => clearTimeout(timer),
      }
    },
  })
}

/** A table with nothing in it yet takes the size of what is pasted, and keeps its header row. */
function replaceEmpty(editor: Editor, slice: Slice) {
  const { state, view } = editor
  if (!isInTable(state)) return false
  const area = pastedCells(slice)
  if (!area || area.width * area.height < 2) return false
  const { table, tableStart } = selectedRect(state)
  if (!empty(table)) return false
  const { tableRow, tableCell, tableHeader } = state.schema.nodes, header = table.firstChild!.firstChild!.type === tableHeader
  const filled = table.type.create(table.attrs, area.rows.map((row, index) => {
    const cells: Node[] = []
    row.forEach(cell => cells.push((header && !index ? tableHeader : tableCell).create(cell.attrs, cell.content)))
    return tableRow.create(null, cells)
  }))
  const at = tableStart - 1, tr = state.tr.replaceWith(at, at + table.nodeSize, filled)
  action(editor, () => view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at + filled.nodeSize - 1), -1)).scrollIntoView()))
  return true
}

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
    return [evenRows(editor), new Plugin({ props: { handlePaste: (view, event, slice) => {
      if (!view.editable) return false
      if (replaceEmpty(editor, slice)) return true
      const data = event.clipboardData, text = data?.getData('text/plain') ?? ''
      if (data?.getData('text/html') || !text.includes('\t') || view.state.selection.$from.parent.type.spec.code) return false
      const lines = parseTable(text)
      if (!isInTable(view.state) && lines.length < 2) return false
      action(editor, () => view.pasteHTML(asTable(lines)))
      return true
    } } })]
  },
})
