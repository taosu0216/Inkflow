import { useContext, useEffect, useMemo, useState, type ClipboardEvent } from 'react'
import type { ReactNodeViewProps } from '@tiptap/react'
import { ChartColumn, ChartLine, Plus, Table2, Trash2, X } from 'lucide-react'
import type { Chart as Data } from '../../../../src/review'
import { action } from '../action'
import { DocumentContext } from '../blocks'
import { Chart } from '../Chart'
import { parseTable } from '../forms/model'
import { Broken, read, Shell } from '../review'
import { peerProps, RowGrip, TextCell, useGrid, usePlaces } from './cells'
import { justAdded } from './fresh'
import { editBlock } from './merge'

const limits = { rows: 400, series: 6 }

const number = (text: string) => {
  const word = text.trim().replaceAll(',', '')
  return !word ? null : Number.isFinite(Number(word)) ? Number(word) : undefined
}

/** A copied table with its own names replaces the data. Plain numbers fill in from where the keyboard is. */
function pasted(chart: Data, row: number, column: number, table: string[][]): Data {
  const named = table.length > 1 && table[0].slice(1).some(word => number(word) === undefined)
  const whole = named && column === 0 && row <= 0, heads = row < 0 || whole, body = heads ? table.slice(1) : table, first = Math.max(0, row)
  const width = column + Math.max(...table.map(line => line.length)), count = whole ? body.length : Math.max(chart.x.length, first + body.length)
  if (width - 1 > limits.series) throw Error('最多 ' + limits.series + ' 列数值，这次有 ' + (width - 1) + ' 列。')
  if (count > limits.rows) throw Error('最多 ' + limits.rows + ' 行，这次有 ' + count + ' 行。')
  const x = Array.from({ length: count }, (_, at) => whole ? '' : chart.x[at] ?? '')
  const series = Array.from({ length: whole ? Math.max(1, width - 1) : Math.max(chart.series.length, width - 1) }, (_, line) =>
    ({ name: whole ? '' : chart.series[line]?.name ?? '', values: Array.from({ length: count }, (_, at) => whole ? null : chart.series[line]?.values[at] ?? null) }))
  if (heads) table[0].forEach((name, index) => { if (column + index > 0) series[column + index - 1].name = name.trim().slice(0, 60) })
  body.forEach((words, offset) => words.forEach((word, index) => {
    const at = column + index
    if (at === 0) { x[first + offset] = word.trim().slice(0, 60); return }
    const value = number(word)
    if (value === undefined) throw Error('「' + word.trim().slice(0, 20) + '」不是数字，没有粘贴。')
    series[at - 1].values[first + offset] = value
  }))
  return { ...chart, x, series }
}

/** What is drawn while some names are still missing. */
const drawable = (chart: Data): Data => ({ ...chart, series: chart.series.map((item, index) => ({ ...item, name: item.name || '数值 ' + (index + 1) })) })

export function ChartNode(view: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const chart = useMemo(() => read<Data>('chart', view.node.attrs.data), [view.node.attrs.data])
  if (!chart) return <Shell type="chart" view={view} label="图表" plain><Broken /></Shell>
  return editing ? <ChartEditor view={view} chart={chart} />
    : <Shell type="chart" view={view} label={chart.title ?? '图表'} plain><Chart chart={drawable(chart)} /></Shell>
}

function ChartEditor({ view, chart }: { view: ReactNodeViewProps; chart: Data }) {
  const { editor, getPos, deleteNode } = view
  const { id, x, series } = chart
  const empty = series.every(item => item.values.every(value => value === null))
  // A chart without numbers has nothing to show but the place to put them.
  const [open, show] = useState(empty)
  const [problem, fail] = useState('')

  const change = (edit: (chart: Data) => Data) => action(editor, () => editBlock(editor, getPos()!, edit))
  const type = (edit: (chart: Data) => Data) => editBlock(editor, getPos()!, edit)
  const set = (key: 'title' | 'unit' | 'note', text: string) => type(now => {
    const next = { ...now, [key]: text }
    if (!text.trim()) delete next[key]
    return next
  })
  const addRow = () => change(now => now.x.length >= limits.rows ? now : { ...now, x: [...now.x, ''], series: now.series.map(item => ({ ...item, values: [...item.values, null] })) })
  const removeRow = (row: number) => change(now => now.x.length === 1 ? now : { ...now, x: now.x.toSpliced(row, 1), series: now.series.map(item => ({ ...item, values: item.values.toSpliced(row, 1) })) })
  const addSeries = () => {
    grid.then(-1, series.length + 1)
    change(now => now.series.length >= limits.series ? now : { ...now, series: [...now.series, { name: '', values: now.x.map(() => null) }] })
  }
  const blank = (chart: Data, row: number) => !chart.x[row] && chart.series.every(item => item.values[row] === null)
  /** What the block holds this instant. A key may follow the words it removed before anything is redrawn. */
  const now = () => read<Data>('chart', editor.state.doc.nodeAt(getPos()!)!.attrs.data)!
  const grid = useGrid(editor, getPos, {
    rows: x.length, columns: series.length + 1,
    addRow: x.length < limits.rows ? addRow : undefined,
    removeRow, emptyRow: row => blank(now(), row),
    emptyAll: () => { const held = now(); return !held.title && !held.note && held.series.every(item => !item.name) && held.x.every((_, row) => blank(held, row)) },
    removeBlock: () => action(editor, () => { deleteNode(); editor.commands.focus() }),
    // The numbers may be folded away. They open first.
    enter: () => { if (open) grid.go(0, 0); else { grid.then(0, 0); show(true) } },
  })
  const places = usePlaces(editor, id)
  useEffect(() => {
    if (!justAdded.delete(id)) return
    const timer = setTimeout(() => grid.root.current?.querySelector<HTMLElement>('[data-title]')?.focus())
    return () => clearTimeout(timer)
  }, [id])

  function paste(event: ClipboardEvent) {
    const target = event.target as HTMLElement, clip = event.clipboardData.getData('text/plain')
    if (!target.dataset.r) return
    event.stopPropagation()
    if (!/[\t\n\r]/.test(clip.replace(/[\r\n]+$/, ''))) return
    event.preventDefault()
    ;(target as HTMLInputElement).blur()
    fail('')
    change(now => {
      try { return pasted(now, Number(target.dataset.r), Number(target.dataset.c), parseTable(clip)) } catch (error) {
        fail((error as Error).message)
        return now
      }
    })
  }
  const value = (line: number, row: number, words: string) => {
    const next = number(words)
    if (next === undefined) return '要填数字'
    type(now => now.series[line] && row < now.x.length ? { ...now, series: now.series.map((item, at) => at === line ? { ...item, values: item.values.with(row, next) } : item) } : now)
  }

  return <Shell type="chart" view={view} label={chart.title ?? '图表'} plain>
    <div ref={grid.root} className="ink-data" onKeyDown={grid.onKeyDown} onPaste={paste} onFocus={places.onFocus} onBlur={places.onBlur}>
      <header>
        <span className="ink-title" data-place="title" {...peerProps(places.peers.get('title'))}>
          <TextCell value={chart.title ?? ''} label="图表标题" placeholder="图表标题" max={120} data={{ 'data-title': '' }} commit={title => set('title', title)} /></span>
        <span className="ink-unit" data-place="unit" {...peerProps(places.peers.get('unit'))}><TextCell value={chart.unit ?? ''} label="单位" placeholder="单位" max={20} commit={unit => set('unit', unit)} /></span>
        <span className="ink-forms" role="radiogroup" aria-label="图表类型">{([['line', '折线图', ChartLine], ['bar', '柱状图', ChartColumn]] as const).map(([form, name, Icon]) =>
          <button key={form} type="button" role="radio" aria-checked={chart.form === form} aria-label={name} title={name} onClick={() => change(now => ({ ...now, form }))}><Icon size={15} /></button>)}</span>
        <button type="button" className="ink-data-toggle" aria-expanded={open} onClick={() => show(!open)}><Table2 size={14} />数据</button>
      </header>
      <Chart chart={drawable(chart)} bare />
      {open && <div className="ink-scroll"><table role="grid" aria-label="图表数据">
        <thead><tr><th className="ink-axis">横轴</th>{series.map((item, line) => <th key={line} data-number data-place={'name/' + line} {...peerProps(places.peers.get('name/' + line))}>
          <span className="ink-head">
            <TextCell value={item.name} label={'第 ' + (line + 1) + ' 组数值的名称'} placeholder={'数值 ' + (line + 1)} max={60} data={{ 'data-r': -1, 'data-c': line + 1 }}
              commit={name => {
                if (name.trim() && series.some((other, at) => at !== line && other.name === name)) return '名称重复了'
                type(now => ({ ...now, series: now.series.map((other, at) => at === line ? { ...other, name: name.trim() ? name : '' } : other) }))
              }} />
            {series.length > 1 && <button type="button" className="ink-column-button" aria-label={'删除列 ' + (item.name || line + 1)} title="删除这一列"
              onClick={() => change(now => ({ ...now, series: now.series.toSpliced(line, 1) }))}><X size={13} /></button>}
          </span>
        </th>)}
          {series.length < limits.series && <th className="ink-add-column"><button type="button" aria-label="添加一列" title="添加一列" onClick={addSeries}><Plus size={15} /></button></th>}
        </tr></thead>
        <tbody>{x.map((label, row) => <tr key={row}>
          <td data-place={row + '/x'} {...peerProps(places.peers.get(row + '/x'))}>
            <TextCell value={label} label={'第 ' + (row + 1) + ' 行的横轴'} max={60} data={{ 'data-r': row, 'data-c': 0 }}
              commit={words => type(now => row < now.x.length ? { ...now, x: now.x.with(row, words.trim() ? words : '') } : now)} />
          </td>
          {series.map((item, line) => <td key={line} data-number data-place={row + '/' + line} {...peerProps(places.peers.get(row + '/' + line))}>
            <TextCell value={item.values[row] === null ? '' : String(item.values[row])} label={(item.name || '数值 ' + (line + 1)) + '，第 ' + (row + 1) + ' 行'} numeric
              data={{ 'data-r': row, 'data-c': line + 1 }} complain={fail} commit={words => value(line, row, words)} />
          </td>)}
          {series.length < limits.series && <td className="ink-add-column" />}
        </tr>)}</tbody>
      </table></div>}
      {open && <RowGrip root={grid.root}>{(row, close) =>
        <button type="button" role="menuitem" className="ink-item is-danger" disabled={x.length === 1} onClick={() => { close(); removeRow(row) }}><Trash2 size={15} /><span>删除这一行</span></button>}</RowGrip>}
      {open && x.length < limits.rows && <button type="button" className="ink-add-row" aria-label="添加一行" title="添加一行" onClick={() => { grid.then(x.length, 0); addRow() }}><Plus size={15} /></button>}
      {problem && <p role="alert" className="ink-data-problem">{problem}</p>}
      {(open || chart.note) && <span className="ink-note" data-place="note" {...peerProps(places.peers.get('note'))}>
        <TextCell value={chart.note ?? ''} label="图下说明" placeholder="图下说明" max={400} commit={note => set('note', note)} /></span>}
    </div>
  </Shell>
}
