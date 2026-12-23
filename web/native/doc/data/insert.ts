import type { ChainedCommands } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { Chart, Records, Stats } from '../../../../src/review'
import { justAdded, newId } from './fresh'

export const emptyRecords = (): Records => ({ type: 'records', id: 'table-' + newId(), columns: [0, 1, 2].map(() => ({ id: 'c' + newId(), label: '', type: 'text' })),
  rows: [0, 1, 2].map(() => ({ id: 'r' + newId() })) })
export const emptyChart = (): Chart => ({ type: 'chart', id: 'chart-' + newId(), form: 'line', x: ['', '', ''], series: [{ name: '', values: [null, null, null] }] })
export const emptyStats = (): Stats => ({ type: 'stats', id: 'stats-' + newId(), items: [0, 1, 2].map(() => ({ id: 'n' + newId(), label: '', value: '' })) })

/** Puts a block in place of an empty line, or after the block in use. The caret waits on a line below it. */
function place(chain: ChainedCommands, type: string, attrs: object) {
  return chain.command(({ tr, state, dispatch }) => {
    const { paragraph } = state.schema.nodes, node = state.schema.nodes[type].create(attrs)
    const { $from } = tr.selection, blank = $from.parent.type.name === 'paragraph' && !$from.parent.content.size && $from.node(-1).canReplaceWith($from.index(-1), $from.index(-1) + 1, node.type)
    const start = blank ? $from.before() : $from.after(1), end = blank ? $from.after() : start
    if (!dispatch) return true
    const last = tr.doc.resolve(end).nodeAfter === null
    tr.replaceWith(start, end, last ? [node, paragraph.create()] : node)
    tr.setSelection(TextSelection.near(tr.doc.resolve(start + node.nodeSize))).scrollIntoView()
    return true
  })
}

export const insertData = (type: 'records' | 'chart' | 'stats') => (chain: ChainedCommands) => {
  const { type: _, ...data } = type === 'records' ? emptyRecords() : type === 'chart' ? emptyChart() : emptyStats()
  justAdded.add(data.id)
  return place(chain, type, { data: JSON.stringify(data) })
}

export const insertTable = (chain: ChainedCommands) => chain.command(({ editor, tr, state, dispatch }) => {
  const { table, tableRow, tableCell, tableHeader, paragraph } = state.schema.nodes
  const row = (cell: typeof tableCell) => tableRow.create(null, [0, 1, 2].map(() => cell.create(null, paragraph.create())))
  const node = table.create(null, [row(tableHeader), row(tableCell), row(tableCell)])
  const { $from } = tr.selection, blank = $from.parent.type.name === 'paragraph' && !$from.parent.content.size && $from.node(-1).canReplaceWith($from.index(-1), $from.index(-1) + 1, table)
  const start = blank ? $from.before() : $from.after(1), end = blank ? $from.after() : start
  if (!dispatch || !editor) return true
  const last = tr.doc.resolve(end).nodeAfter === null
  tr.replaceWith(start, end, last ? [node, paragraph.create()] : node)
  // Into the first cell.
  tr.setSelection(TextSelection.create(tr.doc, start + 4)).scrollIntoView()
  return true
})
