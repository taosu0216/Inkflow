import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Chart as Data } from '../../../src/review'

/** Drawn at the width it is shown at, so labels stay readable on a phone and grow only with the text around them. */
function measure(width: number) {
  const height = Math.round(Math.max(200, Math.min(300, width * .55)))
  const size = { width, height, left: 58, right: 16, top: 14, bottom: 30 }
  return { size, plot: { width: width - size.left - size.right, height: height - size.top - size.bottom } }
}
const full = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const short = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 })

function scale(values: number[], zero: boolean) {
  let low = Math.min(...values), high = Math.max(...values)
  // A bar's length is its value, so bars always start at zero. A line may start closer to its data.
  if (zero || low >= 0 && low < high * .5) low = Math.min(0, low)
  if (zero) high = Math.max(0, high)
  if (low === high) { low -= Math.abs(low) * .1 || 1; high += Math.abs(high) * .1 || 1 }
  const rough = (high - low) / 4, power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= rough)!
  const from = Math.floor(low / step + 1e-9) * step, count = Math.ceil((high - from) / step - 1e-9)
  return Array.from({ length: count + 1 }, (_, index) => Number((from + index * step).toPrecision(12)))
}

/** `bare` leaves out the heading and the note, where an editor draws its own. */
export function Chart({ chart, bare }: { chart: Data; bare?: boolean }) {
  const { form, x, series, unit = '', title } = chart
  const [at, point] = useState<number>()
  const [table, tabulate] = useState(false)
  const drawing = useRef<SVGSVGElement>(null), last = x.length - 1
  const [width, resize] = useState(720), { size, plot } = measure(width)
  useLayoutEffect(() => {
    const node = drawing.current?.parentElement
    if (!node) return
    const fit = () => { if (node.clientWidth) resize(Math.max(260, Math.round(node.clientWidth / Math.max(1, parseFloat(getComputedStyle(node).fontSize) / 15)))) }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(node)
    return () => watch.disconnect()
  }, [table])
  // The editor around the chart listens on its own element, before React does. Answer the arrows first.
  useEffect(() => {
    const node = drawing.current
    if (!node) return
    const press = (event: KeyboardEvent) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      if (!step) return
      event.preventDefault()
      event.stopPropagation()
      point(old => Math.max(0, Math.min(last, (old ?? (step > 0 ? -1 : last + 1)) + step)))
    }
    node.addEventListener('keydown', press)
    return () => node.removeEventListener('keydown', press)
  }, [last, table])
  const name = useId()
  // A finger lifts right after it taps, so on touch the numbers stay until the next tap somewhere else.
  useEffect(() => {
    if (at === undefined) return
    const away = (event: Event) => { if (!drawing.current?.contains(event.target as Node)) point(undefined) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [at])
  const values = series.flatMap(item => item.values.filter(value => value !== null))
  // Where numbers are being typed, the frame waits for them at the size the drawing will have.
  const empty = !values.length
  if (empty && !bare) return <p role="status" className="ink-chart-empty">还没有数据。</p>
  const ticks = empty ? [0, 1, 2, 3, 4] : scale(values, form === 'bar' || new Set(values).size === 1), low = ticks[0], high = ticks[ticks.length - 1]
  const y = (value: number) => size.top + plot.height * (1 - (value - low) / (high - low))
  const band = plot.width / x.length
  const middle = (index: number) => size.left + (form === 'bar' || x.length === 1 ? band * (index + .5) : plot.width * index / (x.length - 1))
  const wide = Math.max(...x.map(label => Array.from(label).reduce((sum, char) => sum + (/[\u2e80-\uffff]/.test(char) ? 12 : 7), 0))) + 14
  const every = Math.max(1, Math.ceil(wide * x.length / plot.width))
  const thick = Math.min(24, (band * .72 - 2 * (series.length - 1)) / series.length)
  const amount = (value: number | null) => value === null ? '无数据' : full.format(value) + unit

  function hover(event: PointerEvent<SVGSVGElement>) {
    const area = event.currentTarget.getBoundingClientRect(), place = (event.clientX - area.left) / area.width * size.width - size.left
    const index = form === 'bar' || x.length === 1 ? Math.floor(place / band) : Math.round(place / plot.width * (x.length - 1))
    point(Math.max(0, Math.min(x.length - 1, index)))
  }
  const line = (item: Data['series'][number]) => item.values.reduce((path, value, index) =>
    value === null ? path : path + (index && item.values[index - 1] !== null ? 'L' : 'M') + middle(index).toFixed(1) + ' ' + y(value).toFixed(1), '')
  function bar(value: number, index: number, order: number) {
    const left = middle(index) - (thick * series.length + 2 * (series.length - 1)) / 2 + order * (thick + 2)
    const base = y(0), tip = y(value), round = Math.min(4, thick / 2, Math.abs(base - tip)), turn = tip < base ? round : -round
    return `M${left} ${base}V${tip + turn}q0 ${-turn} ${round} ${-turn}h${thick - 2 * round}q${round} 0 ${round} ${turn}V${base}Z`
  }
  return <figure className="ink-chart" aria-labelledby={title && !bare ? name : undefined}>
    {!bare && <header>
      {title && <figcaption id={name}>{title}{unit && <small>单位：{unit}</small>}</figcaption>}
      <button type="button" aria-pressed={table} onClick={() => tabulate(!table)}>{table ? '看图' : '看数字'}</button>
    </header>}
    {series.length > 1 && <ul className="ink-legend">{series.map((item, index) => <li key={item.name}><i data-series={index + 1} />{item.name}</li>)}</ul>}
    {table ? <div className="ink-chart-table"><table><thead><tr><th /><>{series.map(item => <th key={item.name}>{item.name}</th>)}</></tr></thead>
      <tbody>{x.map((label, index) => <tr key={index}><th scope="row">{label}</th>{series.map(item => <td key={item.name}>{amount(item.values[index])}</td>)}</tr>)}</tbody></table></div>
      : <div className="ink-plot">
        <svg ref={drawing} viewBox={`0 0 ${size.width} ${size.height}`} role="img" tabIndex={empty ? -1 : 0} aria-label={empty ? '图表还没有数据' : (title ?? '图表') + '。' + series.map(item => {
          const known = item.values.filter(value => value !== null)
          return item.name + '，最低 ' + amount(Math.min(...known)) + '，最高 ' + amount(Math.max(...known))
        }).join('；') + '。按左右方向键查看每个数值。'}
          onPointerMove={hover} onPointerDown={hover} onBlur={() => point(undefined)}
          onPointerLeave={event => { if (event.pointerType === 'mouse') point(undefined) }}>
          {ticks.map(tick => <g key={tick}><line className="ink-grid" x1={size.left} x2={size.width - size.right} y1={y(tick)} y2={y(tick)} />
            {!empty && <text x={size.left - 9} y={y(tick) + 4} textAnchor="end">{(high >= 10_000 ? short : full).format(tick)}</text>}</g>)}
          {empty && <line className="ink-grid" x1={size.left} x2={size.left} y1={size.top} y2={size.top + plot.height} />}
          {x.map((label, index) => index % every === 0 && <text key={index} x={middle(index)} y={size.height - 9}
            textAnchor={form === 'line' && x.length > 1 && index === 0 ? 'start' : form === 'line' && x.length > 1 && index === x.length - 1 ? 'end' : 'middle'}>{label}</text>)}
          {at !== undefined && !empty && (form === 'bar' ? <rect className="ink-band" x={size.left + band * at} y={size.top} width={band} height={plot.height} />
            : <line className="ink-cross" x1={middle(at)} x2={middle(at)} y1={size.top} y2={size.top + plot.height} />)}
          {series.map((item, order) => <g key={item.name} data-series={order + 1}>
            {form === 'line' ? <><path className="ink-curve" d={line(item)} />
              {item.values.map((value, index) => value !== null && (index === at || x.length === 1 || item.values[index - 1] == null && item.values[index + 1] == null)
                && <circle key={index} cx={middle(index)} cy={y(value)} r={4.5} />)}</>
              : item.values.map((value, index) => value !== null && value !== 0 && <path key={index} className="ink-column" d={bar(value, index, order)} />)}
          </g>)}
          {form === 'bar' && low < 0 && <line className="ink-zero" x1={size.left} x2={size.width - size.right} y1={y(0)} y2={y(0)} />}
        </svg>
        {at !== undefined && !empty && <div className="ink-tip" role="status" data-side={middle(at) > size.width / 2 ? 'left' : 'right'} style={{ left: middle(at) / size.width * 100 + '%' }}>
          <b>{x[at]}</b>{series.map((item, index) => <span key={item.name}><i data-series={index + 1} />{item.name}<strong>{amount(item.values[at])}</strong></span>)}
        </div>}
      </div>}
    {!bare && chart.note && <p className="ink-chart-note">{chart.note}</p>}
  </figure>
}
