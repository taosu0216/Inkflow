import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { amount, areas, companies, countries, isFunding, latestOf, money, month, SECTORS, topInvestors, world } from './model.js'
import { Source, Stage, Tile } from './Panels.jsx'

const rounds = companies.flatMap(c => c.rounds.filter(isFunding).map(r => ({ ...r, c })))
const priced = rounds.filter(r => r.usd)
const largest = [...priced].sort((a, b) => b.usd - a.usd)
const W = 360, H = 134
const px = lon => lon + 169 + 5, py = lat => 77 - lat + 1
const REGION = { 美国: [30, 14, 96, 48], 中国: [236, 18, 88, 44], 德国: [158, 10, 52, 34], 英国: [150, 8, 52, 34], 瑞士: [158, 14, 48, 32], 加拿大: [30, 2, 110, 55] }
const FULL = [0, 0, W, H]
const LABEL = { 旧金山湾区: [-18, 7], 纽约: [13, 7], 波士顿: [12, -5], 洛杉矶: [-12, 11], 匹兹堡: [-3, -11], 奥斯汀: [2, 11], 西雅图: [-13, -5], 伦敦: [-13, -4], 慕尼黑: [15, -8], 苏黎世: [-12, 9], 北京: [-3, -10], 上海: [15, 1], 深圳: [6, 11], 杭州: [-14, 6], 苏州: [15, -6], 广州: [-13, 8] }

export function Overview({ company, explore, openSector }) {
  const [country, setCountry] = useState(''), [area, setArea] = useState(null)
  const list = country ? companies.filter(c => c.country === country) : companies
  const shown = country ? largest.filter(r => r.c.country === country) : largest
  return <section className="page overview">
    <h1 className="sr">行业全景</h1>
    <dl className="kpis">
      <div><dt>收录公司</dt><dd>{companies.length}</dd><p>分布在 {countries.length} 个国家</p></div>
      <div><dt>融资记录</dt><dd>{rounds.length}<small>笔</small></dd><p>其中 {priced.length} 笔写明了金额</p></div>
      <div><dt>写明的金额合计</dt><dd>{money(priced.reduce((s, r) => s + r.usd, 0))}</dd><p>2025 年 1 月到 2026 年 11 月</p></div>
      <div><dt>投资方</dt><dd>{topInvestors.length}</dd><p>{topInvestors.filter(i => i.count > 1).length} 个投过两家以上</p></div>
    </dl>
    <div className="atlas">
      <WorldMap country={country} area={area} setArea={setArea} pick={c => { setCountry(c); setArea(null) }} />
      <div className="side">
        <div className="sidehead">
          <label className="select big"><select aria-label="国家" value={country} onChange={e => { setCountry(e.target.value); setArea(null) }}><option value="">全球</option>{countries.map(([n, k]) => <option key={n} value={n}>{n}（{k} 家）</option>)}</select><ChevronDown size={16} aria-hidden="true" /></label>
          {(country || area) && <button className="link" onClick={() => { setCountry(''); setArea(null) }}>重置</button>}
        </div>
        {area ? <AreaList area={area} close={() => setArea(null)} company={company} /> : <Trend country={country} company={company} />}
      </div>
    </div>
    <div className="lower">
      <section>
        <h2>{country || '全球'}金额最大的融资</h2>
        {shown.length ? <ol className="deals">{shown.slice(0, 8).map((r, i) => <li key={i}>
          <button className="row" onClick={() => company(r.c.name)}><Tile name={r.c.name} /><span><b>{r.c.name}</b><small>{r.c.desc}</small></span></button>
          <span className="sum"><b>{amount(r)}</b><small>{r.round || '轮次未写明'}，{month(r.date)}</small></span>
          <Source href={r.src}>{r.sn}</Source>
        </li>)}</ol> : <p className="none">这个国家的公司没有写明金额的融资。</p>}
      </section>
      <div>
        <section>
          <h2>各赛道公司数</h2>
          <Bars rows={SECTORS.map(s => [s, list.filter(c => c.sector === s).length])} unit="家" pick={openSector} />
        </section>
        <section>
          <h2>投得最多的机构</h2>
          <Bars rows={investors(country).slice(0, 8)} unit="家" pick={explore} />
        </section>
      </div>
    </div>
  </section>
}

function investors(country) {
  if (!country) return topInvestors.map(i => [i.node.id, i.count])
  const count = new Map()
  for (const c of companies) if (c.country === country) for (const n of new Set(c.rounds.filter(isFunding).flatMap(r => [...r.lead, ...r.inv]))) count.set(n, (count.get(n) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])
}
export function Bars({ rows, unit, pick }) {
  const max = Math.max(1, ...rows.map(r => r[1]))
  return <ul className="bars">{rows.filter(r => r[1]).map(([name, n]) => <li key={name}><button onClick={() => pick(name)}><span>{name}</span><i><em style={{ width: `${n / max * 100}%` }} /></i><b>{n}<small> {unit}</small></b></button></li>)}</ul>
}

function useBox(target) {
  const [box, setBox] = useState(target), now = useRef(target)
  useEffect(() => {
    const from = now.current, start = performance.now()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { now.current = target; setBox(target); return }
    let id = requestAnimationFrame(function step(t) {
      const p = Math.min(1, Math.max(0, (t - start) / 520)), k = 1 - (1 - p) ** 4
      now.current = from.map((v, i) => v + (target[i] - v) * k); setBox(now.current)
      if (p < 1) id = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(id)
  }, [target])
  return box
}

const dots = (() => {
  const groups = new Map()
  world.rows.forEach((row, y) => [...row].forEach((ch, i) => {
    if (ch === ' ') return
    const key = ch === '.' ? '' : world.names[ch.charCodeAt(0) - 97]
    groups.set(key, `${groups.get(key) ?? ''}M${px(-169 + (y % 2) + i * 2).toFixed(0)} ${py(77 - y * 2)}h0`)
  }))
  return [...groups]
})()
const shade = Object.fromEntries(countries.map(([n, k]) => [n, k > 20 ? 3 : k > 3 ? 2 : 1]))

function WorldMap({ country, pick, area, setArea }) {
  const target = REGION[country] ?? FULL
  const box = useBox(target), k = box[2] / W
  const [tip, setTip] = useState(null), [wide, setWide] = useState(1000), svg = useRef(null)
  useEffect(() => { const o = new ResizeObserver(([e]) => setWide(e.contentRect.width)); o.observe(svg.current); return () => o.disconnect() }, [])
  // label size stays readable in screen pixels at every width
  const u = box[2] / wide, narrow = wide < 560
  const max = areas[0].companies.length
  const size = n => (1.2 + 4.2 * Math.sqrt(n / max)) * Math.max(.27, k)
  const labels = areas.filter((a, i) => k < .6 ? a.country === country : LABEL[a.name] && (narrow ? ['旧金山湾区', '纽约', '伦敦', '北京', '深圳'].includes(a.name) : i < 10))
  const placed = [], notes = []
  for (const a of labels) {
    const [dx, dy] = narrow && a.name === '旧金山湾区' ? [1, 17] : (LABEL[a.name] ?? [9, -6]).map(v => v * (narrow ? 1.25 : 1))
    const x = px(a.lon), y = py(a.lat), tx = x + dx * k, ty = y + dy * k, right = dx >= 0, w = (a.name.length * 12.5 + 24) * u, h = 15 * u
    const at = [right ? tx : tx - w, ty - h / 2, w, h]
    if (placed.some(b => at[0] < b[0] + b[2] && b[0] < at[0] + at[2] && at[1] < b[1] + b[3] && b[1] < at[1] + at[3])) continue
    placed.push(at); notes.push({ a, x, y, tx, ty, right })
  }
  return <figure className="map">
    <svg ref={svg} viewBox={box.join(' ')} role="group" aria-label="公司总部分布图">
      <rect x="-20" y="-20" width="420" height="190" fill="transparent" onClick={() => setArea(null)} />
      {dots.map(([name, d]) => <path key={name} d={d} className="dots" data-shade={shade[name] ?? 0} data-on={country && country === name ? '' : undefined} data-pick={name ? '' : undefined} onClick={name ? () => pick(country === name ? '' : name) : undefined}>{name && <title>{name}</title>}</path>)}
      {areas.map(a => <circle key={a.name} className="city" data-on={area === a ? '' : undefined} data-off={country && a.country !== country ? '' : undefined} cx={px(a.lon)} cy={py(a.lat)} r={size(a.companies.length)} strokeWidth={.5 * k} />)}
      {notes.map(({ a, x, y, tx, ty, right }) => <g key={a.name} className="label">
        <path d={`M${x} ${y}L${tx} ${ty}`} strokeWidth={u} />
        <text x={tx + (right ? 3 : -3) * u} y={ty + 4 * u} fontSize={12.5 * u} strokeWidth={4 * u} textAnchor={right ? 'start' : 'end'}>{a.name} <tspan>{a.companies.length}</tspan></text>
      </g>)}
      {areas.map(a => <circle key={a.name} className="hit" cx={px(a.lon)} cy={py(a.lat)} r={size(a.companies.length) + (narrow ? 6 : 2) * u} role="button" tabIndex={0} aria-label={`${a.name}，${a.companies.length} 家公司`}
        onPointerEnter={() => setTip(a)} onPointerLeave={() => setTip(null)} onFocus={() => setTip(a)} onBlur={() => setTip(null)}
        onClick={() => setArea(area === a ? null : a)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setArea(area === a ? null : a) } }} />)}
    </svg>
    {tip && <div className="tip" style={{ left: `${Math.min(82, Math.max(12, (px(tip.lon) - box[0]) / box[2] * 100))}%`, top: `${(py(tip.lat) - box[1]) / box[3] * 100}%` }}><b>{tip.companies.length} 家</b> {tip.name}<small>{tip.companies.slice(0, 3).map(c => c.name).join('、')}{tip.companies.length > 3 ? ' 等' : ''}</small></div>}
    <figcaption>圆点越大，公司越多。{companies.filter(c => !c.city || c.city === c.country).length} 家没有查到具体城市，图上没有画。</figcaption>
  </figure>
}

function AreaList({ area, close, company }) {
  return <div className="area">
    <h2>{area.name}<span>{area.companies.length} 家</span><button aria-label="关闭城市列表" onClick={close}><X size={16} /></button></h2>
    <ul className="plain">{[...area.companies].sort((a, b) => b.total - a.total).map(c => <li key={c.name}><button className="row" onClick={() => company(c.name)}><Tile name={c.name} /><span><b>{c.name}</b><small>{c.desc}</small></span><Stage value={c.stage} /></button></li>)}</ul>
  </div>
}

function Trend({ country, company }) {
  const data = country ? world.trend[country] : world.trend['全球']
  const [table, setTable] = useState(false)
  if (!data) {
    const recent = companies.filter(c => c.country === country).sort((a, b) => latestOf(b).date.localeCompare(latestOf(a).date))
    return <div className="area"><p className="why">画趋势用的月报很少收录{country}公司，凑不出可靠的曲线。下面是这里最近的融资。</p>
      <ul className="plain">{recent.slice(0, 8).map(c => <li key={c.name}><button className="row" onClick={() => company(c.name)}><Tile name={c.name} /><span><b>{c.name}</b><small>{amount(latestOf(c))}，{latestOf(c).round || '轮次未写明'}</small></span><small className="when">{month(latestOf(c).date)}</small></button></li>)}</ul></div>
  }
  const total = data.reduce((s, q) => s + q[0], 0), known = data.reduce((s, q) => s + q[2], 0)
  return <div className="trend">
    {table ? <table><thead><tr><th scope="col">季度</th><th scope="col">笔数</th><th scope="col">金额</th></tr></thead><tbody>{world.quarters.map((q, i) => <tr key={q}><th scope="row">{q}{i === 7 && '*'}</th><td>{data[i][0]}</td><td>{money(data[i][1] * 1000)}</td></tr>)}</tbody></table> : <>
      <Line title="融资笔数" color="#1b1c22" values={data.map(q => q[0])} format={v => `${v} 笔`} />
      <Line title="写明的金额" color="#6d4bd8" values={data.map(q => q[1])} format={v => money(v * 1000)} />
    </>}
    <p className="why">按月报里的 {total} 笔统计，{known} 笔有金额，也包括无人机、自动驾驶和军工。{(!country || country === '美国') && '26Q1 的高点主要是 Waymo 一笔 160 亿美元。'}*26Q4 只有 10 月和 11 月。</p>
    <button className="link" onClick={() => setTable(!table)}>{table ? '看曲线' : '看数字'}</button>
  </div>
}
function Line({ title, color, values, format }) {
  const [at, setAt] = useState(null)
  const w = 360, h = 104, l = 20, r = 22, t = 16, b = 20, max = Math.max(...values) * 1.08 || 1
  const x = i => l + i * (w - l - r) / (values.length - 1), y = v => h - b - v / max * (h - t - b)
  const last = values.length - 1, i = at ?? last
  const line = vs => vs.map((v, j) => `${j ? 'L' : 'M'}${x(j).toFixed(1)} ${y(v).toFixed(1)}`).join('')
  const move = e => { const box = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) / box.width * w - l) / ((w - l - r) / last))))) }
  return <figure className="line">
    <figcaption>{title}<span>{world.quarters[i]}{i === last && '*'} <b>{format(values[i])}</b></span></figcaption>
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${title}：${values.map((v, j) => `${world.quarters[j]} ${format(v)}`).join('，')}`} tabIndex={0} onPointerMove={move} onPointerLeave={() => setAt(null)}
      onKeyDown={e => { if (e.key === 'ArrowLeft') setAt(Math.max(0, i - 1)); if (e.key === 'ArrowRight') setAt(Math.min(last, i + 1)) }} onBlur={() => setAt(null)}>
      <path d={`M${l} ${h - b}H${w - r}`} stroke="#d9dae0" />
      {at !== null && <path d={`M${x(at)} ${t - 8}V${h - b}`} stroke="#c4c5ce" />}
      <path d={line(values.slice(0, -1))} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <path d={`M${x(last - 1)} ${y(values[last - 1])}L${x(last)} ${y(values[last])}`} fill="none" stroke={color} strokeWidth="2" strokeDasharray="4 4" />
      <circle cx={x(i)} cy={y(values[i])} r="4.5" fill={i === last ? '#fff' : color} stroke={i === last ? color : '#fff'} strokeWidth="2" />
      {world.quarters.map((q, j) => <text key={q} x={x(j)} y={h - 5} textAnchor="middle">{q}{j === last && '*'}</text>)}
    </svg>
  </figure>
}
