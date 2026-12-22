import { useCallback, useContext, useMemo, useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { parseCsv } from '../../../../src/csv'
import { Chart } from '../Chart'
import { Complaint, Field, FormContext, Segments, type Update } from './fields'
import { CellComplaints, CsvButton, Sheet, type SheetColumn } from './Sheet'
import { chartTable, fresh, limits, pasteChart, preview, type ChartDraft, type Value } from './model'

export function ChartForm({ draft, update }: { draft: ChartDraft; update: Update<ChartDraft> }) {
  const { errors } = useContext(FormContext)
  const [refused, refuse] = useState('')
  const now = useRef(draft)
  now.current = draft
  const columns = useMemo((): SheetColumn[] => [{ key: 'x', name: '横轴', type: 'text', hint: '例如：第 1 周' },
    ...draft.series.map((item): SheetColumn => ({ key: item.key, name: item.name, type: 'number', hint: '例如：120' }))], [draft.series])
  const set = useCallback((key: string, column: string, value: Value) =>
    update(old => ({ ...old, rows: old.rows.map(row => row.key === key ? { ...row, cells: { ...row.cells, [column]: value } } : row) })), [update])
  const remove = useCallback((key: string) => update(old => ({ ...old, rows: old.rows.filter(row => row.key !== key) })), [update])
  const add = () => update(old => ({ ...old, rows: [...old.rows, { key: fresh('k'), cells: {} }] }))
  /** A table that does not fit is refused whole, so nothing is half imported. */
  function replace(next: () => ChartDraft) {
    try {
      const result = next()
      update(() => result)
      refuse('')
    } catch (error) { refuse((error as Error).message) }
  }
  const shown = useMemo(() => preview(draft), [draft])
  return <>
    <div className="ink-fields">
      <Field label="标题（可不填）" at="title">{control => <input {...control} data-autofocus value={draft.title} placeholder="例如：每周访问"
        onChange={event => { const title = event.target.value; update(old => ({ ...old, title })) }} />}</Field>
      <div className="ink-field"><span aria-hidden="true">图表类型</span>
        <Segments label="图表类型" value={draft.form} options={[['line', '折线'], ['bar', '柱状']]} choose={form => update(old => ({ ...old, form }))} /></div>
      <Field label="单位（可不填）" at="unit">{control => <input {...control} className="ink-short" value={draft.unit} placeholder="次、元、%"
        onChange={event => { const unit = event.target.value; update(old => ({ ...old, unit })) }} />}</Field>
    </div>
    <div className="ink-chart-edit">
      <section aria-label="数据">
        <Sheet label="图表数据" columns={columns} rows={draft.rows} errors={errors} set={set} remove={remove} add={add}
          paste={(row, column, table) => replace(() => pasteChart(now.current, row, column, table))}
          head={(column, index) => index === 0 ? <span className="ink-head-x" tabIndex={0} data-r="-1" data-c="0">横轴</span> : <>
            <input data-r="-1" data-c={index} aria-label={'第 ' + index + ' 列数值的名称'} aria-invalid={!!errors['series.' + (index - 1)] || undefined} value={column.name} placeholder="例如：访问量"
              onChange={event => { const name = event.target.value; update(old => ({ ...old, series: old.series.map(item => item.key === column.key ? { ...item, name } : item) })) }} />
            <button type="button" className="ink-icon" aria-label={'删除列 ' + (column.name || index)} title={draft.series.length === 1 ? '至少留一列' : '删除这一列'} disabled={draft.series.length === 1}
              onClick={() => update(old => ({ ...old, series: old.series.filter(item => item.key !== column.key) }))}><Trash2 size={14} /></button>
          </>} />
        <CellComplaints errors={errors} />
        <Complaint at="rows" />
        <Complaint at="series" />
        {draft.series.map((item, index) => <Complaint key={item.key} at={'series.' + index} />)}
        <div className="ink-row-actions">
          <button type="button" className="ink-add" disabled={draft.rows.length >= limits.points} onClick={add}><Plus size={15} />添加一行</button>
          <button type="button" className="ink-add" disabled={draft.series.length >= limits.series}
            onClick={() => update(old => ({ ...old, series: [...old.series, { key: fresh('s'), name: '系列 ' + (old.series.length + 1) }] }))}><Plus size={15} />添加一列</button>
          <CsvButton fail={refuse} load={source => replace(() => chartTable(now.current, parseCsv(source)))} />
        </div>
        {refused && <p role="alert" className="ink-form-error">{refused}</p>}
        <p className="ink-hint">可以从 Excel、Numbers、飞书表格复制后直接粘贴。连同第一行名称粘到左上角，会换掉整张表。</p>
      </section>
      <section className="ink-preview" aria-label="预览"><Chart chart={shown} /></section>
    </div>
    <Field label="图下说明（可不填）" at="note">{control => <input {...control} value={draft.note} onChange={event => { const note = event.target.value; update(old => ({ ...old, note })) }} />}</Field>
  </>
}
