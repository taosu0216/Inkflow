import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { TableMap, addColumn, addRow } from '@tiptap/pm/tables'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, GripHorizontal, GripVertical, Heading, Merge, Plus, Split, Trash2, type LucideIcon } from 'lucide-react'
import { action, format } from './action'
import { Menu } from './data/cells'
import './data/data.css'

type Box = { left: number; top: number; width: number; height: number }
type Place = {
  /** The table under the pointer or around the caret, and the cell the caret is in when it is in this one. */
  table: Box; cell?: Box; pos: number; header?: boolean
  /** How far right there is room. */
  edge: number
}

/** Lives on the edges of a table, so nothing covers a cell: add at the end, or open the row or column in use. */
export function TableBar({ editor }: { editor: Editor }) {
  const [place, setPlace] = useState<Place>()
  useEffect(() => {
    const page = editor.view.dom.closest<HTMLElement>('.ink-page')!, frame = page.closest<HTMLElement>('.ink-native')!
    let hovered: Element | undefined, waiting = 0
    const update = () => {
      const { $from } = editor.state.selection
      let depth = $from.depth
      while (depth > 0 && $from.node(depth).type.name !== 'table') depth--
      const typing = depth > 0 && (editor.isFocused || !!document.activeElement?.closest('.ink-pop,.ink-table-tool'))
      const wrapper = hovered?.isConnected ? hovered : typing ? editor.view.nodeDOM($from.before(depth)) as Element : undefined
      const element = wrapper?.querySelector('table')
      if (!wrapper || !element) return setPlace(undefined)
      const base = frame.getBoundingClientRect(), view = page.getBoundingClientRect(), rect = element.getBoundingClientRect(), clip = wrapper.getBoundingClientRect()
      if (rect.bottom < view.top + 30 || rect.top > view.bottom - 30) return setPlace(undefined)
      const box = (from: DOMRect | { left: number; top: number; width: number; height: number }): Box => ({ left: from.left - base.left, top: from.top - base.top, width: from.width, height: from.height })
      const pos = editor.view.posAtDOM(element.querySelector('tr')!, 0) - 2
      let cell: Box | undefined, header = false
      if (typing && $from.before(depth) === pos && $from.depth > depth + 1) {
        const dom = editor.view.nodeDOM($from.before(depth + 2)) as HTMLElement | null
        const found = dom?.getBoundingClientRect()
        if (found && found.right > clip.left && found.left < clip.right) cell = box(found)
        header = $from.node(depth + 2).type.name === 'tableHeader'
      }
      setPlace({ table: box({ left: clip.left, top: rect.top, width: Math.min(rect.width, clip.width), height: rect.height }), cell, pos, header, edge: base.width })
    }
    const hover = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const target = event.target as Element, wrapper = target.closest?.('.tableWrapper')
      clearTimeout(waiting)
      if (wrapper && editor.view.dom.contains(wrapper)) { if (hovered !== wrapper) { hovered = wrapper; update() } }
      else if (hovered && !target.closest?.('.ink-table-tool,.ink-pop')) waiting = window.setTimeout(() => { hovered = undefined; update() }, 250)
    }
    // Typing elsewhere takes the edges back to where the caret is.
    const typed = () => { hovered = undefined }
    // Leaving the text is itself reported as a change, before the keyboard has arrived anywhere else.
    let asked = 0
    const later = () => { clearTimeout(asked); asked = window.setTimeout(update) }
    update()
    editor.on('transaction', later)
    editor.view.dom.addEventListener('keydown', typed)
    frame.addEventListener('pointermove', hover)
    page.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      clearTimeout(waiting)
      clearTimeout(asked)
      editor.off('transaction', later)
      editor.view.dom.removeEventListener('keydown', typed)
      frame.removeEventListener('pointermove', hover)
      page.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [editor])
  if (!place) return null
  const { table, cell, pos, header } = place
  // The handle of the whole block sits beside the top of the table. The first row's own stays below it.
  const rowTop = cell ? Math.max(cell.top + cell.height / 2 - 12, table.top + 27) : 0

  /** Adds at the far end of the table and puts the caret in what is new. */
  function grow(direction: 'row' | 'column') {
    const node = editor.state.doc.nodeAt(pos) as Node | null
    if (node?.type.name !== 'table') return
    const map = TableMap.get(node), rect = { map, table: node, tableStart: pos + 1, left: 0, top: 0, right: map.width, bottom: map.height }
    action(editor, () => {
      const tr = direction === 'row' ? addRow(editor.state.tr, rect, map.height) : addColumn(editor.state.tr, rect, map.width)
      const grown = tr.doc.nodeAt(pos)!, next = TableMap.get(grown)
      const at = pos + 1 + next.map[direction === 'row' ? (next.height - 1) * next.width : next.width - 1]
      editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))).scrollIntoView())
      editor.view.focus()
    })
  }
  const item = (close: () => void, label: string, Icon: LucideIcon, run: Parameters<typeof format>[1], disabled?: boolean, danger?: boolean) =>
    <button type="button" role="menuitem" className={'ink-item' + (danger ? ' is-danger' : '')} disabled={disabled}
      onClick={() => { close(); editor.view.focus(); format(editor, run) }}><Icon size={15} /><span>{label}</span></button>
  const common = (close: () => void) => <>
    {editor.can().mergeCells() && item(close, '合并单元格', Merge, chain => chain.mergeCells())}
    {editor.can().splitCell() && item(close, '拆分单元格', Split, chain => chain.splitCell())}
    {item(close, '删除整张表', Trash2, chain => chain.deleteTable(), false, true)}
  </>
  return <div className="ink-table-tools">
    <button type="button" className="ink-table-tool ink-table-add" aria-label="添加一列" title="添加一列" onMouseDown={event => event.preventDefault()} onClick={() => grow('column')}
      style={{ left: Math.min(table.left + table.width + 3, place.edge - 19), top: table.top, width: 18, height: table.height }}><Plus size={14} /></button>
    <button type="button" className="ink-table-tool ink-table-add" aria-label="添加一行" title="添加一行" onMouseDown={event => event.preventDefault()} onClick={() => grow('row')}
      style={{ left: table.left, top: table.top + table.height + 3, width: table.width, height: 18 }}><Plus size={14} /></button>
    {cell && <>
      <span className="ink-table-tool" onMouseDown={event => event.preventDefault()} style={{ left: cell.left + cell.width / 2 - 14, top: table.top - 7 }}>
        <Menu label="这一列" className="ink-table-handle is-column" face={<GripHorizontal size={13} />}>{close => <>
          {item(close, '在左侧插入一列', ArrowLeft, chain => chain.addColumnBefore())}
          {item(close, '在右侧插入一列', ArrowRight, chain => chain.addColumnAfter())}
          {item(close, '删除这一列', Trash2, chain => chain.deleteColumn())}
          {common(close)}
        </>}</Menu></span>
      <span className="ink-table-tool" onMouseDown={event => event.preventDefault()} style={{ left: table.left - 11, top: rowTop, height: Math.min(24, cell.top + cell.height - rowTop - 1) }}>
        <Menu label="这一行" className="ink-table-handle is-row" face={<GripVertical size={12} />}>{close => <>
          {item(close, '在上方插入一行', ArrowUp, chain => chain.addRowBefore())}
          {item(close, '在下方插入一行', ArrowDown, chain => chain.addRowAfter())}
          {cell.top - table.top < 4 && item(close, header ? '取消表头' : '设为表头', Heading, chain => chain.toggleHeaderRow())}
          {item(close, '删除这一行', Trash2, chain => chain.deleteRow())}
          {common(close)}
        </>}</Menu></span>
    </>}
  </div>
}
