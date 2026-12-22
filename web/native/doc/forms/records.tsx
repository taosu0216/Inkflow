import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Plus, SlidersHorizontal, Trash2 } from 'lucide-react'
import type { Column } from '../../../../src/review'
import { Complaint, Field, FormContext, type Update } from './fields'
import { CellComplaints, CsvButton, Sheet } from './Sheet'
import { limits, newColumn, newRow, pasteRecords, recordsTable, retype, type ColumnDraft, type RecordsDraft, type Value } from './model'

const types: [Column['type'], string][] = [['text', '文字'], ['number', '数字'], ['select', '单选'], ['date', '日期'], ['check', '勾选'], ['link', '网址']]
const totals: [NonNullable<Column['total']>, string][] = [['sum', '合计'], ['average', '平均'], ['min', '最低'], ['max', '最高'], ['count', '条数']]

function Settings({ column, index, draft, update, close }: { column: ColumnDraft; index: number; draft: RecordsDraft; update: Update<RecordsDraft>; close: () => void }) {
  const { errors } = useContext(FormContext)
  const written = column.options?.join('\n') ?? ''
  const [choices, write] = useState(written)
  const clean = (text: string) => text.split('\n').map(line => line.trim()).filter(Boolean)
  // Keep the half-typed line. Only take over when the options changed somewhere else, such as a paste.
  useEffect(() => { write(old => clean(old).join('\n') === written ? old : written) }, [written])
  const change = (edit: Partial<ColumnDraft>) => update(old => ({ ...old, columns: old.columns.map(item => item.key === column.key ? { ...item, ...edit } : item) }))
  const move = (step: number) => update(old => {
    const columns = [...old.columns]
    columns.splice(index + step, 0, ...columns.splice(index, 1))
    return { ...old, columns }
  })
  const name = column.label || '第 ' + (index + 1) + ' 列'
  return <section className="ink-column-settings" role="group" aria-label={'列设置：' + name}>
    <header><b>「{name}」这一列</b><button type="button" className="ink-link" onClick={close}>收起</button></header>
    <div className="ink-fields">
      <Field label="类型">{control => <select {...control} value={column.type} onChange={event => { const type = event.target.value as Column['type']; update(old => retype(old, column.key, type)) }}>
        {types.map(([type, text]) => <option key={type} value={type}>{text}</option>)}
        {!types.some(([type]) => type === column.type) && <option value={column.type}>{column.type}</option>}
      </select>}</Field>
      <Field label="合计方式">{control => <select {...control} value={column.total ?? ''} onChange={event => change({ total: (event.target.value || undefined) as Column['total'] })}>
        <option value="">不合计</option>
        {totals.map(([total, text]) => (total === 'count' || column.type === 'number') && <option key={total} value={total}>{text}</option>)}
      </select>}</Field>
      <label className="ink-tick"><input type="checkbox" checked={column.editable === true} onChange={event => change({ editable: event.target.checked })} />允许看的人修改</label>
    </div>
    {column.type === 'select' && <Field label="单选选项，每行一个" at={'column.' + column.key + '.options'}>{control =>
      <textarea {...control} rows={4} value={choices} onChange={event => { write(event.target.value); change({ options: clean(event.target.value) }) }} />}</Field>}
    <div className="ink-row-actions">
      <button type="button" className="ink-add" disabled={index === 0} onClick={() => move(-1)}><ArrowLeft size={15} />左移</button>
      <button type="button" className="ink-add" disabled={index === draft.columns.length - 1} onClick={() => move(1)}>右移<ArrowRight size={15} /></button>
      <button type="button" className="ink-add ink-danger" disabled={draft.columns.length === 1}
        onClick={() => { update(old => ({ ...old, columns: old.columns.filter(item => item.key !== column.key) })); close() }}><Trash2 size={15} />删除这一列</button>
    </div>
    {errors['column.' + column.key] && <p className="ink-form-error">{errors['column.' + column.key]}</p>}
  </section>
}

export function RecordsForm({ draft, update }: { draft: RecordsDraft; update: Update<RecordsDraft> }) {
  const { errors } = useContext(FormContext)
  const [picked, pick] = useState('')
  const [refused, refuse] = useState('')
  const now = useRef(draft)
  now.current = draft
  const columns = useMemo(() => draft.columns.map(column => ({ key: column.key, name: column.label, type: column.type, options: column.options })), [draft.columns])
  const set = useCallback((key: string, column: string, value: Value) =>
    update(old => ({ ...old, rows: old.rows.map(row => row.key === key ? { ...row, cells: { ...row.cells, [column]: value } } : row) })), [update])
  const remove = useCallback((key: string) => update(old => ({ ...old, rows: old.rows.filter(row => row.key !== key) })), [update])
  const add = () => update(old => old.rows.length >= limits.rows ? old : { ...old, rows: [...old.rows, newRow()] })
  function replace(next: () => RecordsDraft) {
    try {
      const result = next()
      update(() => result)
      refuse('')
    } catch (error) { refuse((error as Error).message) }
  }
  const at = draft.columns.findIndex(column => column.key === picked)
  // A column with a problem that only its settings can fix opens by itself.
  const broken = draft.columns.find(column => errors['column.' + column.key + '.options'])
  useEffect(() => { if (broken) pick(broken.key) }, [broken?.key])
  return <>
    <Field label="标题（可不填）" at="title">{control => <input {...control} data-autofocus value={draft.title} placeholder="例如：待办清单"
      onChange={event => { const title = event.target.value; update(old => ({ ...old, title })) }} />}</Field>
    {at >= 0 && <Settings key={picked} column={draft.columns[at]} index={at} draft={draft} update={update} close={() => pick('')} />}
    <Sheet label="数据表内容" columns={columns} rows={draft.rows} errors={errors} set={set} remove={remove} add={add}
      paste={(row, column, table) => replace(() => pasteRecords(now.current, row, column, table))}
      head={(column, index) => {
        const known = draft.columns[index], name = column.name || '第 ' + (index + 1) + ' 列'
        return <>
          <input data-r="-1" data-c={index} aria-label={'第 ' + (index + 1) + ' 列的名称'} aria-invalid={!!errors['column.' + column.key] || undefined} value={column.name} placeholder={index ? '列名' : '例如：事项'}
            onChange={event => { const label = event.target.value; update(old => ({ ...old, columns: old.columns.map(item => item.key === column.key ? { ...item, label } : item) })) }} />
          <button type="button" className="ink-column-button" aria-label={'设置列 ' + name} title="类型、合计、删除" aria-expanded={picked === column.key}
            onClick={() => pick(picked === column.key ? '' : column.key)}>
            <SlidersHorizontal size={12} />{types.find(([type]) => type === known.type)?.[1] ?? known.type}{known.editable && ' · 可改'}</button>
        </>
      }} />
    <CellComplaints errors={errors} />
    <Complaint at="rows" />
    <Complaint at="columns" />
    <div className="ink-row-actions">
      <button type="button" className="ink-add" disabled={draft.rows.length >= limits.rows} onClick={add}><Plus size={15} />添加一行</button>
      <button type="button" className="ink-add" disabled={draft.columns.length >= limits.columns} onClick={() => {
        const column = newColumn('列 ' + (draft.columns.length + 1))
        update(old => ({ ...old, columns: [...old.columns, column] }))
        pick(column.key)
      }}><Plus size={15} />添加一列</button>
      <CsvButton fail={refuse} load={source => replace(() => recordsTable(now.current, source))} />
      <small>{draft.rows.length} 行</small>
    </div>
    {refused && <p role="alert" className="ink-form-error">{refused}</p>}
    <p className="ink-hint">可以从 Excel、Numbers、飞书表格复制后直接粘贴。连同第一行列名粘到左上角，会换掉整张表。</p>
  </>
}
