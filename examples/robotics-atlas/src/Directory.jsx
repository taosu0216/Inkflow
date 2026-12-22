import { useMemo, useState } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { companies, countries, latestOf, money, month, SECTORS, STAGES } from './model.js'
import { Marks, Stage, Tile } from './Panels.jsx'

const SHOW = 7
const SORT = {
  recent: ['最近融资', (a, b) => latestOf(b).date.localeCompare(latestOf(a).date) || b.total - a.total],
  total: ['融资金额', (a, b) => b.total - a.total],
  name: ['名称', (a, b) => a.name.localeCompare(b.name, 'zh-CN')],
}

export function Directory({ lists, toggle, company, sector, setSector }) {
  const [query, setQuery] = useState(''), [country, setCountry] = useState(''), [stage, setStage] = useState(''), [sort, setSort] = useState('total')
  const [open, setOpen] = useState(() => new Set())
  const found = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return companies.filter(c => (!country || c.country === country) && (!stage || c.stage === stage) && (!sector || c.sector === sector) && words.every(w => c.search.includes(w))).sort(SORT[sort][1])
  }, [query, country, stage, sector, sort])
  const filtered = query || country || stage || sector
  const groups = SECTORS.map(name => [name, found.filter(c => c.sector === name)]).filter(([, list]) => list.length)
  return <section className="page directory">
    <h1>公司图谱</h1>
    <div className="filters">
      <label className="search"><Search size={16} aria-hidden="true" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="公司、城市、投资方或创始人" aria-label="搜索公司" />{query && <button aria-label="清空搜索" onClick={() => setQuery('')}><X size={15} /></button>}</label>
      <Select label="赛道" value={sector} set={setSector} options={SECTORS} />
      <Select label="国家" value={country} set={setCountry} options={countries.map(c => c[0])} />
      <Select label="阶段" value={stage} set={setStage} options={STAGES} />
      <label className="select"><span>排序</span><select value={sort} onChange={e => setSort(e.target.value)}>{Object.entries(SORT).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></label>
    </div>
    <p className="count" role="status">{found.length} 家公司{filtered && <button className="link" onClick={() => { setQuery(''); setCountry(''); setStage(''); setSector('') }}>清除筛选</button>}</p>
    {found.length ? <div className={groups.length < 3 ? 'groups few' : 'groups'}>{groups.map(([name, list]) => {
      const all = open.has(name) || groups.length < 3
      return <section key={name}>
        <h2>{name}<span>{list.length} 家</span></h2>
        <ul>{(all ? list : list.slice(0, SHOW)).map(c => <li key={c.name}>
          <button className="row" onClick={() => company(c.name)}>
            <Tile name={c.name} />
            <span><b>{c.name}</b><small>{c.desc}</small><small className="meta">{c.city && c.city !== c.country ? c.city : c.country}<i>{sort === 'recent' ? month(latestOf(c).date) : c.total ? money(c.total) : '金额未披露'}</i></small></span>
            <Stage value={c.stage} />
          </button>
          <Marks name={c.name} lists={lists} toggle={toggle} />
        </li>)}</ul>
        {groups.length >= 3 && list.length > SHOW && <button className="more" aria-expanded={all} onClick={() => setOpen(s => { const n = new Set(s); n.has(name) ? n.delete(name) : n.add(name); return n })}>{all ? '收起' : `展开其余 ${list.length - SHOW} 家`}</button>}
      </section>
    })}</div> : <p className="none">没有符合条件的公司。可以少选一个条件，或换个词。</p>}
  </section>
}
function Select({ label, value, set, options }) {
  return <label className="select" data-on={value ? '' : undefined}><span>{label}</span><select value={value} onChange={e => set(e.target.value)}><option value="">全部</option>{options.map(o => <option key={o}>{o}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></label>
}
