import { ArrowUpRight, Bookmark, Columns3, Waypoints } from 'lucide-react'
import { amount, byName, latestOf, money, month } from './model.js'

export const Tile = ({ name }) => <span className="tile" aria-hidden="true">{[...name][0].toUpperCase()}</span>
export const Stage = ({ value }) => <span className="stage" data-stage={value}>{value === '未写明' ? '轮次未写明' : value}</span>
export const Source = ({ href, children }) => <a className="source" href={href} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={13} aria-hidden="true" /></a>
const Unknown = () => <span className="unknown">未查到</span>

export function Marks({ name, lists, toggle }) {
  const saved = lists.saved.includes(name), compare = lists.compare.includes(name)
  return <span className="marks">
    <button aria-pressed={saved} aria-label={`${saved ? '取消收藏' : '收藏'} ${name}`} title={saved ? '取消收藏' : '收藏'} onClick={() => toggle('saved', name)}><Bookmark size={15} fill={saved ? 'currentColor' : 'none'} /></button>
    <button aria-pressed={compare} aria-label={`${compare ? '移出对比' : '加入对比'} ${name}`} title={compare ? '移出对比' : '加入对比'} onClick={() => toggle('compare', name)}><Columns3 size={15} /></button>
  </span>
}

function Investors({ names, explore, lead }) {
  return names.map(n => <button className="chip" data-lead={lead || undefined} key={n} onClick={() => explore(n)}>{n}{lead && <small>领投</small>}</button>)
}

export function CompanyPanel({ c, lists, toggle, explore }) {
  const saved = lists.saved.includes(c.name), compare = lists.compare.includes(c.name)
  return <>
    <h2><Tile name={c.name} />{c.name}</h2>
    <p className="lead">{c.desc}</p>
    <div className="actions">
      <button aria-pressed={saved} onClick={() => toggle('saved', c.name)}><Bookmark size={15} fill={saved ? 'currentColor' : 'none'} />{saved ? '已收藏' : '收藏'}</button>
      <button aria-pressed={compare} onClick={() => toggle('compare', c.name)}><Columns3 size={15} />{compare ? '已加入对比' : '加入对比'}</button>
      <button onClick={() => explore(c.name)}><Waypoints size={15} />看关系</button>
    </div>
    <dl className="facts">
      <div><dt>总部</dt><dd>{c.country}，{c.city && c.city !== c.country ? c.city : <>城市<Unknown /></>}</dd></div>
      <div><dt>成立</dt><dd>{c.founded ? `${c.founded} 年` : <Unknown />}</dd></div>
      <div><dt>赛道</dt><dd>{c.sector}</dd></div>
      <div><dt>已收录融资</dt><dd>{c.total ? money(c.total) : '金额未披露'}</dd></div>
      {c.url && <div><dt>官网</dt><dd><Source href={c.url.replace(/^http:/, 'https:')}>{new URL(c.url).hostname.replace(/^www\./, '')}</Source></dd></div>}
    </dl>
    <h3>融资记录</h3>
    <ol className="rounds">{c.rounds.map((r, i) => <li key={i}>
      <time>{month(r.date)}</time>
      <p><b>{amount(r)}</b> {r.round || '轮次未写明'}</p>
      {!r.kind && (r.lead.length + r.inv.length ? <div className="chips"><Investors names={r.lead} explore={explore} lead /><Investors names={r.inv} explore={explore} /></div> : <p>投资方<Unknown /></p>)}
      <Source href={r.src}>{r.sn}</Source>
    </li>)}</ol>
    <h3>创始团队</h3>
    {c.people.length ? <ul className="people">{c.people.map(p => <li key={p.name}>
      <p><button className="link" onClick={() => explore(p.name)}>{p.name}</button> {p.role}</p>
      {p.past.length > 0 && <p className="quiet">曾在 {p.past.join('、')}</p>}
      <Source href={p.src}>{p.sn}</Source>
    </li>)}</ul> : <p><Unknown /></p>}
  </>
}

export function SavedPanel({ lists, toggle, company }) {
  return <>
    <h2>我的收藏</h2>
    {lists.saved.length ? <ul className="plain">{lists.saved.map(n => <li key={n}>
      <button className="row" onClick={() => company(n)}><Tile name={n} /><span><b>{n}</b><small>{byName.get(n).desc}</small></span></button>
      <Marks name={n} lists={lists} toggle={toggle} />
    </li>)}</ul> : <p className="lead">在公司图谱或公司详情里点书签，公司会出现在这里。收藏只有你自己能看到。</p>}
  </>
}

export function ComparePanel({ lists, toggle, company }) {
  const list = lists.compare.map(n => byName.get(n))
  const rows = [['赛道', c => c.sector], ['总部', c => [c.country, c.city !== c.country && c.city].filter(Boolean).join('，')], ['成立', c => c.founded ?? <Unknown />],
    ['阶段', c => <Stage value={c.stage} />], ['已收录融资', c => c.total ? money(c.total) : '金额未披露'],
    ['最近一笔', c => <>{month(latestOf(c).date)}<br />{amount(latestOf(c))}</>],
    ['领投方', c => [...new Set(c.rounds.flatMap(r => r.lead))].join('、') || <Unknown />],
    ['创始团队', c => c.people.map(p => p.name).join('、') || <Unknown />]]
  const shared = list.length > 1 ? [...new Set(list[0].rounds.flatMap(r => [...r.lead, ...r.inv]))].filter(x => list.every(c => c.rounds.some(r => [...r.lead, ...r.inv].includes(x)))) : []
  return <>
    <h2>公司对比</h2>
    {list.length ? <>
      <div className="scroll"><table><thead><tr><th scope="col"><span className="sr">项目</span></th>{list.map(c => <th scope="col" key={c.name}><button className="link" onClick={() => company(c.name)}>{c.name}</button><button className="remove" aria-label={`移出 ${c.name}`} onClick={() => toggle('compare', c.name)}>移除</button></th>)}</tr></thead>
        <tbody>{rows.map(([name, get]) => <tr key={name}><th scope="row">{name}</th>{list.map(c => <td key={c.name}>{get(c)}</td>)}</tr>)}</tbody></table></div>
      {list.length > 1 && <p className="lead">{shared.length ? `共同投资方：${shared.join('、')}` : '这几家没有共同投资方。'}</p>}
    </> : <p className="lead">在公司图谱里点对比图标，最多选 4 家，这里会并排列出它们的融资和团队。</p>}
  </>
}
