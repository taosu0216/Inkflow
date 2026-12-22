import { useContext, useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react'
import type { ReactNodeViewProps } from '@tiptap/react'
import {
  ArrowDown, ArrowDownAZ, ArrowLeft, ArrowRight, ArrowUp, ArrowUpAZ, Calendar, Check, CheckSquare, FileUp, Hash, Link2, List, PencilLine, Plus, Trash2, Type, type LucideIcon,
} from 'lucide-react'
import { cellProblem, type Cell, type Column, type Records } from '../../../../src/review'
import type { FeedbackEntry } from '../../../../src/feedback'
import { decidedCell, outdatedCell } from '../../../../src/decisions'
import { ReviewContext } from '../../../review'
import { action } from '../action'
import { DocumentContext } from '../blocks'
import { Broken, read, Shell, signed } from '../review'
import { matching, show, tableText } from '../reviewIndex'
import { showDay } from '../days'
import { finish, fromData, limits, parseTable, pasteRecords, recordsTable, retype, toData, type RecordsDraft } from '../forms/model'
import { leave, Menu, peerProps, TextCell, useGrid, usePlaces, RowGrip } from './cells'
import { justAdded, newId } from './fresh'
import { editBlock } from './merge'
import { Chip, ValueCell } from './Values'

type Row = Records['rows'][number]
const types: [Column['type'], string, LucideIcon][] = [['text', '文字', Type], ['number', '数字', Hash], ['select', '单选', List], ['date', '日期', Calendar], ['check', '勾选', CheckSquare], ['link', '网址', Link2]]
const totalNames = { sum: '合计', average: '平均', min: '最低', max: '最高', count: '条数' }

function total(column: Column, values: (Cell | undefined)[]) {
  const filled = values.filter(value => value !== undefined && value !== null && value !== '')
  if (column.total === 'count') return filled.length
  const numbers = filled as number[]
  if (!numbers.length) return
  const sum = numbers.reduce((a, b) => a + b, 0)
  return Number((column.total === 'sum' ? sum : column.total === 'average' ? sum / numbers.length : column.total === 'min' ? Math.min(...numbers) : Math.max(...numbers)).toPrecision(12))
}

/** A stored decision this column can show. Anything else is left out rather than drawn. */
function decisionFor(entry: FeedbackEntry | undefined, column: Column) {
  if (!entry || entry.kind !== 'cell' || !column.editable) return
  const { value } = entry
  return value === null || typeof value === 'object' || !cellProblem(column, value) ? entry : undefined
}

/** Rows and columns are moved, pasted and retyped with the same rules the import uses. */
function rework(block: Records, change: (draft: RecordsDraft) => RecordsDraft) {
  const { type: _, ...data } = block
  const written = toData('records', change(fromData('records', data)))
  const result = finish('records', written)
  // The shared check names a cell by its column's id. People know it by the name at the top.
  if ('problem' in result) throw Error(result.problem.replace(/^第 (\d+) 个行的(\S+) /, (_, row, id) =>
    '第 ' + row + ' 行的「' + ((written as Records).columns.find(column => column.id === id)?.label || id) + '」'))
  return { type: 'records' as const, ...JSON.parse(result.data) as Omit<Records, 'type'> }
}

export function RecordsNode(view: ReactNodeViewProps) {
  const block = useMemo(() => read<Records>('records', view.node.attrs.data), [view.node.attrs.data])
  return block ? <Table view={view} block={block} /> : <Shell type="records" view={view} label="数据表" plain><Broken /></Shell>
}

function ColumnMenu({ column, at, count, sorted, change, sort, fail, close }: {
  column: Column; at: number; count: number; sorted?: boolean; change: (change: (block: Records) => Records) => void
  sort: (down: boolean | undefined) => void; fail: (problem: string) => void; close: () => void
}) {
  const [option, write] = useState('')
  const set = (edit: Partial<Column>) => change(block => ({ ...block, columns: block.columns.map(item => item.id === column.id ? { ...item, ...edit } : item) }))
  const move = (step: number) => change(block => {
    const columns = [...block.columns], from = columns.findIndex(item => item.id === column.id)
    if (from < 0 || from + step < 0 || from + step >= columns.length) return block
    columns.splice(from + step, 0, ...columns.splice(from, 1))
    return { ...block, columns }
  })
  function kind(type: Column['type']) {
    close()
    if (type === column.type) return
    change(block => {
      try { return rework(block, draft => retype(draft, draft.columns.find(item => item.id === column.id)!.key, type)) } catch (error) {
        fail('没有换类型。' + (error as Error).message)
        return block
      }
    })
  }
  const item = (label: string, Icon: LucideIcon, run: () => void, disabled?: boolean, danger?: boolean) =>
    <button type="button" role="menuitem" className={'ink-item' + (danger ? ' is-danger' : '')} disabled={disabled} onClick={() => { close(); run() }}><Icon size={15} /><span>{label}</span></button>
  const add = () => {
    const name = option.trim()
    if (name && !column.options!.includes(name) && column.options!.length < limits.choices) set({ options: [...column.options!, name] })
    write('')
  }
  return <>
    <div className="ink-types" role="group" aria-label="列类型">{types.map(([type, name, Icon]) =>
      <button key={type} type="button" role="menuitemradio" aria-checked={column.type === type} onClick={() => kind(type)}><Icon size={15} />{name}</button>)}</div>
    {column.type === 'select' && <div className="ink-options-edit">
      {column.options!.map(name => <span key={name}><Chip option={name} />
        <button type="button" aria-label={'删除选项 ' + name} onClick={() => change(block => ({ ...block,
          columns: block.columns.map(item => item.id === column.id ? { ...item, options: item.options!.filter(other => other !== name) } : item),
          // A cell cannot keep a choice the column no longer offers.
          rows: block.rows.map(row => { if (row[column.id] !== name) return row; const { [column.id]: _, ...rest } = row; return rest as Row }),
        }))}><Trash2 size={13} /></button></span>)}
      <input aria-label="添加选项" placeholder="添加选项" maxLength={60} value={option} onChange={event => write(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); add() } }} onBlur={add} />
    </div>}
    {column.type === 'number' && <div className="ink-totals" role="group" aria-label="列底统计">{(['sum', 'average', 'min', 'max'] as const).map(total =>
      <button key={total} type="button" role="menuitemcheckbox" aria-checked={column.total === total} onClick={() => set({ total: column.total === total ? undefined : total })}>{totalNames[total]}</button>)}</div>}
    <button type="button" role="menuitemcheckbox" aria-checked={!!column.editable} className="ink-item" onClick={() => set({ editable: column.editable ? undefined : true })}>
      <PencilLine size={15} /><span>让看的人填</span>{column.editable && <Check size={15} />}</button>
    {item(sorted === false ? '取消排序' : '升序排列', ArrowDownAZ, () => sort(sorted === false ? undefined : false))}
    {item(sorted === true ? '取消排序' : '降序排列', ArrowUpAZ, () => sort(sorted === true ? undefined : true))}
    {item('左移', ArrowLeft, () => move(-1), at === 0)}
    {item('右移', ArrowRight, () => move(1), at === count - 1)}
    {item('删除这一列', Trash2, () => change(block => ({ ...block, columns: block.columns.filter(other => other.id !== column.id),
      rows: block.rows.map(row => { const { [column.id]: _, ...rest } = row; return rest as Row }) })), count === 1, true)}
  </>
}

function Table({ view, block }: { view: ReactNodeViewProps; block: Records }) {
  const { editor, getPos, deleteNode } = view
  const { editing } = useContext(DocumentContext)
  const { canDecide, entry, decide } = useContext(ReviewContext)
  const [order, sorting] = useState<{ column: string; down: boolean; ids: string[] }>()
  const [query, search] = useState('')
  const [problem, fail] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const { columns, rows, id } = block

  const decision = (row: string, column: Column) => decisionFor(entry(id + '/' + row + '/' + column.id), column)
  const cell = (row: Row, column: Column): Cell | undefined => {
    const changed = decision(row.id, column)
    return changed && changed.value !== null && !outdatedCell(changed, row[column.id] ?? null) ? decidedCell(changed.value) : row[column.id]
  }
  const text = useMemo(() => tableText(columns, rows, cell), [block, entry])
  const outdated = useMemo(() => rows.flatMap(row => columns.flatMap(column => {
    const changed = decision(row.id, column)
    return changed && outdatedCell(changed, row[column.id] ?? null) ? [{ row, column, changed }] : []
  })), [block, entry])
  // The order stays as it was sorted, so a row does not jump away while someone types in it.
  const sorted = order ? [...order.ids.flatMap(found => rows.filter(row => row.id === found)), ...rows.filter(row => !order.ids.includes(row.id))] : rows
  const shown = matching(sorted, text, query)
  function sort(column: Column, down: boolean | undefined) {
    if (down === undefined) return sorting(undefined)
    const empty = (value: unknown) => value === undefined || value === null
    const ids = [...rows].sort((a, b) => {
      const [x, y] = [cell(a, column), cell(b, column)]
      if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y))
      const by = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'zh-CN', { numeric: true })
      return down ? -by : by
    }).map(row => row.id)
    sorting({ column: column.id, down, ids })
  }

  /** A change made by one press or choice is a step of its own to undo. Typing is grouped by time. */
  const change = (edit: (block: Records) => Records) => action(editor, () => editBlock(editor, getPos()!, edit))
  const type = (edit: (block: Records) => Records) => editBlock(editor, getPos()!, edit)
  const write = (row: string, column: string, value: Cell, run = type) => run(now => ({ ...now, rows: now.rows.map(item => {
    if (item.id !== row) return item
    const next = { ...item, [column]: value }
    if (value === null) delete (next as Record<string, unknown>)[column]
    return next
  }) }))
  /** Cells people may fill are answers, signed and sent. The rest is the table itself. */
  const answers = (column: Column) => canDecide && !!column.editable
  function save(row: Row, column: Column, value: Cell) {
    if (!answers(column)) return write(row.id, column.id, value, column.type === 'text' || column.type === 'number' || column.type === 'link' ? type : change)
    const original = row[column.id] ?? null
    if (value === (cell(row, column) ?? null)) return
    // Going back to the author's value is not a change any more.
    void decide(id + '/' + row.id + '/' + column.id, 'cell', value === original ? null : value ?? { cleared: true })
  }
  const addOption = (row: Row, column: Column, option: string) => change(now => ({ ...now,
    columns: now.columns.map(item => item.id === column.id ? { ...item, options: [...item.options ?? [], option] } : item),
    rows: now.rows.map(item => item.id === row.id ? { ...item, [column.id]: option } : item) }))

  const addRow = (after?: string) => change(now => now.rows.length >= limits.rows ? now
    : { ...now, rows: now.rows.toSpliced(after === undefined ? now.rows.length : now.rows.findIndex(row => row.id === after) + 1, 0, { id: 'r' + newId() }) })
  const removeRow = (found: string) => change(now => ({ ...now, rows: now.rows.filter(row => row.id !== found) }))
  const addColumn = () => {
    grid.then(-1, columns.length)
    change(now => now.columns.length >= limits.columns ? now : { ...now, columns: [...now.columns, { id: 'c' + newId(), label: '', type: 'text' }] })
  }
  const remove = () => action(editor, () => { deleteNode(); editor.commands.focus() })
  const blank = (row: Row) => columns.every(column => cell(row, column) === undefined || cell(row, column) === null)
  /** What the block holds this instant. A key may follow the words it removed before anything is redrawn. */
  const now = () => read<Records>('records', editor.state.doc.nodeAt(getPos()!)!.attrs.data)!
  const grid = useGrid(editor, getPos, {
    rows: shown.length, columns: columns.length,
    addRow: editing && !query && rows.length < limits.rows ? () => addRow() : undefined,
    removeRow: editing ? row => removeRow(shown[row].id) : undefined,
    emptyRow: row => blank(now().rows.find(item => item.id === shown[row].id)!),
    emptyAll: () => editing && !now().title && now().columns.every(column => !column.label) && now().rows.every(blank),
    removeBlock: remove,
    enter: () => { grid.go(-1, 0) },
  })
  const places = usePlaces(editor, id)
  useEffect(() => {
    if (!justAdded.delete(id)) return
    const timer = setTimeout(() => grid.go(-1, 0))
    return () => clearTimeout(timer)
  }, [id])

  /** A copied table lands where the keyboard is and adds the rows and columns it needs. */
  function paste(event: ClipboardEvent) {
    const target = event.target as HTMLElement, clip = event.clipboardData.getData('text/plain')
    if (!target.dataset.r) return
    event.stopPropagation()
    if (!editing || !/[\t\n\r]/.test(clip.replace(/[\r\n]+$/, ''))) return
    event.preventDefault()
    const at = Number(target.dataset.r), column = Number(target.dataset.c)
    load(now => rework(now, draft => pasteRecords(draft, at < 0 ? -1 : now.rows.findIndex(row => row.id === shown[at].id), column, parseTable(clip))))
    ;(document.activeElement as HTMLElement).blur()
    sorting(undefined)
  }
  function load(next: (block: Records) => Records) {
    fail('')
    change(now => { try { return next(now) } catch (error) { fail((error as Error).message); return now } })
  }

  const titled = block.title !== undefined
  return <Shell type="records" view={view} label={block.title ?? '数据表'} plain actions={editing &&
    <button type="button" className="ink-tool" aria-label="导入 CSV" title="导入 CSV" onClick={() => picker.current!.click()}><FileUp size={17} /></button>}>
    <div ref={grid.root} className="ink-data" onKeyDown={grid.onKeyDown} onPaste={paste} onFocus={places.onFocus} onBlur={places.onBlur}>
      <header>
        {editing ? <span className="ink-title" data-place="title" {...peerProps(places.peers.get('title'))}>
          <TextCell value={block.title ?? ''} label="表名" placeholder="表名" max={120} data={{ 'data-title': '' }}
            commit={title => type(now => { const { title: _, ...rest } = now; return title.trim() ? { ...rest, title } : rest })} /></span>
          : titled && <h4>{block.title}</h4>}
        {rows.length > 8 && <input type="search" aria-label="查找行" placeholder="查找" value={query} onChange={event => search(event.target.value)} />}
        {(rows.length > 8 || query) && <small>{query ? shown.length + ' / ' : ''}{rows.length} 行</small>}
      </header>
      <div className="ink-scroll" tabIndex={editing ? undefined : 0} role="region" aria-label={(block.title ?? '数据表') + '内容'}><table role={editing ? 'grid' : undefined}>
        <thead><tr>{columns.map((column, at) => {
          const name = column.label || '第 ' + (at + 1) + ' 列', sorted = order?.column === column.id ? order.down : undefined
          const Icon = types.find(([kind]) => kind === column.type)![2], arrow = sorted === undefined ? null : sorted ? <ArrowDown size={13} /> : <ArrowUp size={13} />
          return <th key={column.id} data-number={column.type === 'number' || undefined} data-place={column.id} {...peerProps(places.peers.get(column.id))}
            aria-sort={sorted === undefined ? undefined : sorted ? 'descending' : 'ascending'}>
            {editing ? <span className="ink-head">
              <TextCell value={column.label} label={'第 ' + (at + 1) + ' 列的名称'} placeholder="列名" max={60} data={{ 'data-r': -1, 'data-c': at }}
                commit={label => type(now => ({ ...now, columns: now.columns.map(item => item.id === column.id ? { ...item, label } : item) }))} />
              {column.editable && <PencilLine size={12} className="ink-fillable" aria-label="看的人可以填" />}
              <Menu label={'设置列 ' + name} className="ink-column-button" face={<>{arrow}<Icon size={14} /></>}>
                {close => <ColumnMenu column={column} at={at} count={columns.length} sorted={sorted} change={change} sort={down => sort(column, down)} fail={fail} close={close} />}
              </Menu>
            </span> : <button type="button" onClick={() => sort(column, sorted === undefined ? false : sorted ? undefined : true)}>{column.label}{arrow}</button>}
          </th>
        })}
          {editing && columns.length < limits.columns && <th className="ink-add-column"><button type="button" aria-label="添加一列" title="添加一列" onClick={addColumn}><Plus size={15} /></button></th>}
        </tr></thead>
        <tbody>{shown.map((row, number) => <tr key={row.id}>{columns.map((column, at) => {
          const value = cell(row, column), stored = decision(row.id, column), place = row.id + '/' + column.id
          const label = (column.label || '第 ' + (at + 1) + ' 列') + '，' + (show(columns[0], row[columns[0].id]) || '第 ' + (number + 1) + ' 行')
          const changed = stored && stored.value !== null && !outdatedCell(stored, row[column.id] ?? null) ? stored : undefined
          return <td key={column.id} data-type={column.type} data-number={column.type === 'number' || undefined} data-changed={!!changed || undefined}
            data-place={place} {...peerProps(places.peers.get(place))} title={changed ? signed(changed) + '，原来是 ' + (show(column, row[column.id]) || '空') : undefined}>
            {editing || answers(column) ? <ValueCell column={column} value={value} label={label} data={{ 'data-r': number, 'data-c': at }} whole={answers(column)} complain={fail}
              save={next => save(row, column, next)} addOption={editing && !answers(column) ? option => addOption(row, column, option) : undefined} />
              : column.type === 'link' && value ? <a href={String(value)} target="_blank" rel="noopener noreferrer nofollow">{String(value).replace(/^https?:\/\//, '')}</a>
              : column.type === 'select' && value ? <Chip option={String(value)} />
              : column.type === 'check' ? value === true && <Check size={15} aria-label="是" />
              : column.type === 'date' && value ? <time dateTime={String(value)}>{showDay(String(value))}</time> : show(column, value)}
          </td>
        })}{editing && columns.length < limits.columns && <td className="ink-add-column" />}</tr>)}</tbody>
        {columns.some(column => column.total) && <tfoot><tr>{columns.map(column => <td key={column.id} data-number={column.type === 'number' || undefined}>
          {column.total && <><small>{totalNames[column.total]}</small> {show({ ...column, type: 'number' }, total(column, shown.map(row => cell(row, column))))}</>}</td>)}
          {editing && columns.length < limits.columns && <td className="ink-add-column" />}</tr></tfoot>}
      </table></div>
      {editing && <RowGrip root={grid.root}>{(number, close) => shown[number] && <>
        <button type="button" role="menuitem" className="ink-item" onClick={() => { close(); addRow(shown[number - 1]?.id ?? '') }}><ArrowUp size={15} /><span>在上方插入一行</span></button>
        <button type="button" role="menuitem" className="ink-item" onClick={() => { close(); addRow(shown[number].id) }}><ArrowDown size={15} /><span>在下方插入一行</span></button>
        <button type="button" role="menuitem" className="ink-item is-danger" disabled={rows.length === 1} onClick={() => { close(); removeRow(shown[number].id) }}><Trash2 size={15} /><span>删除这一行</span></button>
      </>}</RowGrip>}
      {editing && !query && rows.length < limits.rows && <button type="button" className="ink-add-row" aria-label="添加一行" title="添加一行"
        onClick={() => { grid.then(shown.length, 0); addRow() }}><Plus size={15} /></button>}
    </div>
    {editing && <input ref={picker} hidden type="file" accept=".csv,text/csv" aria-label="导入 CSV" onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void file.text().then(source => load(now => rework(now, draft => recordsTable(draft, source))), error => fail((error as Error).message))
    }} />}
    {!shown.length && <p role="status" className="ink-missing">{rows.length ? '没有符合的行。' : '还没有数据。'}</p>}
    {problem && <p role="alert" className="ink-data-problem">{problem}</p>}
    {outdated.length > 0 && <ul className="ink-outdated" role="status">{outdated.map(({ row, column, changed }) => <li key={row.id + '/' + column.id}>
      {show(columns[0], row[columns[0].id]) || row.id} 的{column.label}：作者后来写成了「{show(column, row[column.id]) || '空'}」，{changed.mine ? '你' : changed.author}之前改的「{show(column, decidedCell(changed.value)) || '空'}」不再生效。
      {canDecide && <button type="button" onClick={() => void decide(id + '/' + row.id + '/' + column.id, 'cell', null)}>知道了</button>}
    </li>)}</ul>}
  </Shell>
}
