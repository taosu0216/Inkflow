import { memo, useLayoutEffect, useRef, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import type { Column } from '../../../../src/review'
import { isBlank, isTicked, parseTable, type Row, type Value } from './model'

export type SheetColumn = { key: string; name: string; type: Column['type']; options?: string[]; /** Shown in an empty first line. */ hint?: string }
type Set = (row: string, column: string, value: Value) => void

type LineProps = { row: Row; number: number; columns: SheetColumn[]; bad: string; set: Set; remove: (row: string) => void }
// A table can hold ten thousand cells. Typing in one must redraw one line.
const Line = memo(function Line({ row, number, columns, bad, set, remove }: LineProps) {
  const problems: Record<string, string> = bad ? JSON.parse(bad) : {}
  return <div role="row" className="ink-line-row">
    <span role="rowheader">{number + 1}</span>
    {columns.map((column, index) => {
      const value = row.cells[column.key], text = value === undefined || value === null ? '' : String(value), problem = problems[column.key]
      const shared = { 'data-r': number, 'data-c': index, 'aria-label': (column.name || '第 ' + (index + 1) + ' 列') + '，第 ' + (number + 1) + ' 行', 'aria-invalid': !!problem || undefined, title: problem }
      return <span role="gridcell" key={column.key}>
        {column.type === 'check' ? <input {...shared} type="checkbox" checked={isTicked(value)} onChange={event => set(row.key, column.key, event.target.checked)} />
          : column.type === 'select' ? <select {...shared} value={text} onChange={event => set(row.key, column.key, event.target.value)}>
            <option value="">（空）</option>
            {column.options?.map((option, at) => <option key={at}>{option}</option>)}
            {text && !column.options?.includes(text) && <option>{text}</option>}
          </select>
            // A value the date picker cannot show stays visible as text until it is fixed.
            : <input {...shared} type={column.type === 'date' && /^(\d{4}-\d{2}-\d{2})?$/.test(text) ? 'date' : 'text'} inputMode={column.type === 'number' ? 'decimal' : column.type === 'link' ? 'url' : undefined}
              placeholder={number === 0 && isBlank(row) ? column.hint : undefined} value={text} onChange={event => set(row.key, column.key, event.target.value)} />}
      </span>
    })}
    <span role="gridcell"><button type="button" data-r={number} data-c={columns.length} className="ink-icon" aria-label={'删除第 ' + (number + 1) + ' 行'} title="删除这一行" onClick={() => remove(row.key)}><Trash2 size={14} /></button></span>
  </div>
})

type Props = {
  label: string
  columns: SheetColumn[]
  rows: Row[]
  errors: Record<string, string>
  /** The control for one column name. It carries data-r="-1" so keys and paste find it. */
  head: (column: SheetColumn, index: number) => ReactNode
  set: Set
  remove: (row: string) => void
  add: () => void
  paste: (row: number, column: number, table: string[][]) => void
}

/** Cells that behave like a spreadsheet: arrows, Enter and Tab move, and a copied table can be pasted in. */
export function Sheet({ label, columns, rows, errors, head, set, remove, add, paste }: Props) {
  const grid = useRef<HTMLDivElement>(null), pending = useRef<[number, number]>(undefined)
  const cell = (row: number, column: number) => grid.current?.querySelector<HTMLElement>(`[data-r="${row}"][data-c="${column}"]`)
  function go(row: number, column: number) {
    const target = cell(row, column)
    if (!target) return false
    target.focus()
    if (target instanceof HTMLInputElement && target.type === 'text') target.select()
    return true
  }
  useLayoutEffect(() => {
    if (pending.current && go(...pending.current)) pending.current = undefined
  }, [rows.length])

  function press(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLInputElement
    if (!target.dataset.r || event.nativeEvent.isComposing || event.keyCode === 229 || event.altKey || event.metaKey || event.ctrlKey) return
    const row = Number(target.dataset.r), column = Number(target.dataset.c), { key, shiftKey } = event
    const typed = target.tagName === 'INPUT' && target.type === 'text', date = target.type === 'date', button = target.tagName === 'BUTTON'
    let to: [number, number] | undefined
    if (key === 'Enter' && !button) {
      event.preventDefault()
      if (!shiftKey && row === rows.length - 1) { pending.current = [row + 1, column]; add(); return }
      to = [row + (shiftKey ? -1 : 1), column]
    } else if ((key === 'ArrowDown' || key === 'ArrowUp') && !date && !shiftKey) to = [row + (key === 'ArrowDown' ? 1 : -1), column]
    else if ((key === 'ArrowLeft' || key === 'ArrowRight') && !date && !shiftKey) {
      const step = key === 'ArrowRight' ? 1 : -1
      // Inside a word the arrows move the caret. At its edge, or with all of it selected, they move to the next cell.
      const all = typed && target.selectionStart === 0 && target.selectionEnd === target.value.length
      const edge = typed && target.selectionStart === target.selectionEnd && target.selectionStart === (step > 0 ? target.value.length : 0)
      if (typed && !all && !edge) return
      to = [row, column + step]
    } else if (key === 'Tab' && row >= 0 && !button && !date) {
      let next = column + (shiftKey ? -1 : 1), line = row
      if (next >= columns.length) { next = 0; line++ }
      if (next < 0) { next = columns.length - 1; line-- }
      if (line < 0 || line >= rows.length) return
      to = [line, next]
    }
    if (to && go(...to)) event.preventDefault()
  }

  function pasted(event: ClipboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement, text = event.clipboardData.getData('text/plain')
    // One plain value goes into the field as usual. Only a table spreads over cells.
    if (!target.dataset.r || !/[\t\n\r]/.test(text.replace(/[\r\n]+$/, ''))) return
    event.preventDefault()
    paste(Number(target.dataset.r), Number(target.dataset.c), parseTable(text))
  }

  const style = { '--cells': `38px repeat(${columns.length}, minmax(128px, 1fr)) 36px`, '--least': 74 + 128 * columns.length + 'px' } as CSSProperties
  return <div className="ink-sheet" style={style}>
    <div ref={grid} role="grid" aria-label={label} aria-rowcount={rows.length + 1} onKeyDown={press} onPaste={pasted}>
      <div role="row" className="ink-line-row ink-line-head">
        <span role="columnheader" aria-label="行号" />
        {columns.map((column, index) => <span role="columnheader" key={column.key}>{head(column, index)}</span>)}
        <span role="columnheader" aria-label="删除行" />
      </div>
      {rows.map((row, number) => {
        const bad = Object.fromEntries(columns.flatMap(column => { const problem = errors['cell.' + row.key + '.' + column.key]; return problem ? [[column.key, problem]] : [] }))
        return <Line key={row.key} row={row} number={number} columns={columns} set={set} remove={remove} bad={Object.keys(bad).length ? JSON.stringify(bad) : ''} />
      })}
    </div>
  </div>
}

/** The first few messages about column names and cells. Each is also marked where it is. */
export function CellComplaints({ errors }: { errors: Record<string, string> }) {
  // Options have their message beside their own field, in the column settings.
  const found = Object.entries(errors).filter(([key]) => /^(cell|column)\./.test(key) && !key.endsWith('.options')).map(([, message]) => message)
  return found.length ? <ul className="ink-form-error">{found.slice(0, 4).map((message, index) => <li key={index}>{message}</li>)}
    {found.length > 4 && <li>还有 {found.length - 4} 处。</li>}</ul> : null
}

export function CsvButton({ load, fail }: { load: (source: string) => void; fail: (message: string) => void }) {
  return <label className="ink-filebutton">导入 CSV
    <input type="file" aria-label="导入 CSV" accept=".csv,text/csv" onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void file.text().then(load).catch(error => fail((error as Error).message))
    }} /></label>
}
