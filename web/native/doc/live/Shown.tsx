import { useState } from 'react'
import type { Cell, Shown } from '../../../../src/live'
import { Chart } from '../Chart'

const amount = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 })
const plain = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4, useGrouping: false })
// A year or a ticket number reads wrong with a comma in it.
const figure = (value: number) => (Math.abs(value) >= 10_000 ? amount : plain).format(value)
const address = /^https?:\/\/[^\s]+$/i

/** Words from another service. They are only ever text: nothing here reads them as markup or code. */
function Words({ text, limit }: { text: string; limit: number }) {
  const [open, show] = useState(false)
  if (text.length <= limit && text.split('\n').length <= 6) return <>{text}</>
  const lines = text.split('\n'), short = lines.slice(0, 6).join('\n').slice(0, limit)
  return <>
    <span className="ink-live-short">{open ? text : short + '…'}</span>
    {/* Paper has no button to press, so it always gets the whole text. */}
    <span className="ink-live-full">{text}</span>
    <button type="button" className="ink-live-more" aria-expanded={open} onClick={() => show(!open)}>{open ? '收起' : '展开'}</button>
  </>
}

function Value({ value }: { value: Cell }) {
  if (value === null || value === '') return <span className="ink-live-none">—</span>
  if (typeof value === 'boolean') return <>{value ? '是' : '否'}</>
  if (typeof value === 'number') return <>{figure(value)}</>
  if (address.test(value)) {
    const short = value.replace(/^https?:\/\/(?:www\.)?/i, '')
    return <a href={value} target="_blank" rel="noopener noreferrer" title={value}>{short.length > 44 ? short.slice(0, 43) + '…' : short}</a>
  }
  return <Words text={value} limit={60} />
}

export function ShownView({ shown, id }: { shown: Shown; id: string }) {
  if (shown.view === 'value') return <div className="ink-live-value">
    <strong data-long={typeof shown.value === 'string' && shown.value.length > 12 || undefined}><Value value={shown.value} /></strong>
    {shown.label && <span>{shown.label}</span>}
  </div>
  if (shown.view === 'text') return shown.text ? <p className="ink-live-text"><Words text={shown.text} limit={600} /></p> : <p className="ink-live-empty">现在没有内容。</p>
  if (shown.view === 'table') {
    const numeric = shown.columns.map((_, index) => shown.rows.some(row => row[index] !== null) && shown.rows.every(row => row[index] === null || typeof row[index] === 'number'))
    if (!shown.rows.length) return <p className="ink-live-empty">现在没有数据。</p>
    return <>
      <div className="ink-live-scroll" tabIndex={0} role="region" aria-label="数据表格">
        <table>
          <thead><tr>{shown.columns.map((column, index) => <th key={column.key} scope="col" data-number={numeric[index] || undefined}>{column.label}</th>)}</tr></thead>
          <tbody>{shown.rows.map((row, at) => <tr key={at}>{row.map((value, index) =>
            <td key={index} data-number={numeric[index] || undefined} data-size={typeof value !== 'string' || address.test(value) ? undefined : value.length > 24 ? 'long' : value.length <= 10 ? 'short' : undefined}><Value value={value} /></td>)}</tr>)}</tbody>
        </table>
      </div>
      {shown.total > shown.rows.length && <p className="ink-live-note">共 {shown.total} 条，这里显示前 {shown.rows.length} 条。</p>}
      {shown.more && shown.total <= shown.rows.length && <p className="ink-live-note">还有更多，这里显示前 {shown.rows.length} 条。</p>}
    </>
  }
  return <Chart chart={{ type: 'chart', id, form: shown.view, x: shown.x, series: shown.series,
    ...shown.total > shown.x.length && { note: '共 ' + shown.total + ' 条，这里画了' + (shown.dates ? '最近的 ' : '前 ') + shown.x.length + ' 条。' } }} />
}
