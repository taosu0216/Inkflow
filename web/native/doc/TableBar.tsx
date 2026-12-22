import { useEffect, useState } from 'react'
import type { ChainedCommands, Editor } from '@tiptap/core'
import { BetweenHorizontalEnd, BetweenVerticalEnd, Columns3, Combine, PanelTop, Rows3, Trash2, type LucideIcon } from 'lucide-react'
import { Tool } from '../toolbar'
import { format } from './action'

const tools: [string, LucideIcon, (chain: ChainedCommands) => ChainedCommands][] = [
  ['在下方加一行', BetweenHorizontalEnd, chain => chain.addRowAfter()],
  ['在右侧加一列', BetweenVerticalEnd, chain => chain.addColumnAfter()],
  ['切换表头', PanelTop, chain => chain.toggleHeaderRow()],
  ['合并或拆分单元格', Combine, chain => chain.mergeOrSplit()],
  ['删除当前行', Rows3, chain => chain.deleteRow()],
  ['删除当前列', Columns3, chain => chain.deleteColumn()],
  ['删除表格', Trash2, chain => chain.deleteTable()],
]

/** Sits on the edge of the table that holds the caret, so it never covers a cell. */
export function TableBar({ editor }: { editor: Editor }) {
  const [place, setPlace] = useState<{ left: number; top: number }>()
  useEffect(() => {
    const page = editor.view.dom.closest<HTMLElement>('.ink-page')!
    const update = () => {
      const { $from } = editor.state.selection
      let depth = $from.depth
      while (depth > 0 && $from.node(depth).type.name !== 'table') depth--
      const node = depth > 0 && editor.isFocused && editor.view.nodeDOM($from.before(depth))
      const frame = page.closest('.ink-native')!.getBoundingClientRect(), box = page.getBoundingClientRect()
      const rect = node instanceof Element && node.getBoundingClientRect()
      if (!rect || rect.bottom < box.top + 40 || rect.top > box.bottom) return setPlace(undefined)
      setPlace({ left: Math.max(8, rect.left - frame.left), top: Math.max(box.top - frame.top + 4, rect.top - frame.top - 42) })
    }
    update()
    editor.on('transaction', update)
    editor.on('blur', update)
    page.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => {
      editor.off('transaction', update)
      editor.off('blur', update)
      page.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [editor])
  if (!place) return null
  return <div className="ink-bar" role="group" aria-label="表格" style={place}>
    {tools.map(([label, Icon, run], index) => <Tool key={label} icon={Icon} label={label} onClick={() => format(editor, run)}>
      {index === 4 || index === 5 ? <b className="ink-minus" /> : null}</Tool>)}
  </div>
}
