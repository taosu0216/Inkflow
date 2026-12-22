import companies from './data/companies.json'
import world from './data/world.json'

export { companies, world }
export const SECTORS = ['人形与通用机器人', '机器人大脑', '工业与制造', '仓储与物流', '医疗与实验室', '感知与零部件', '巡检、农业与服务', '建筑与工程', '数据与开发工具']
export const STAGES = ['早期', 'A 轮', 'B 轮', 'C 轮及以后', '已上市', '未写明']
export const byName = new Map(companies.map(c => [c.name, c]))

/** Stage follows the newest financing whose source names a round. */
export function stageOf(company) {
  for (const { round = '', kind } of company.rounds) {
    if (kind === 'ipo') return '已上市'
    if (/Pre-IPO|[C-I]\d?\+* 轮/.test(round)) return 'C 轮及以后'
    if (/B\d?\+* 轮/.test(round) && !/Pre-B/.test(round)) return 'B 轮'
    if (/A\d?\+* 轮|Pre-B/.test(round)) return 'A 轮'
    if (/种子|天使/.test(round)) return '早期'
  }
  return '未写明'
}

export const isFunding = round => !round.kind
export const totalOf = company => company.rounds.filter(isFunding).reduce((sum, r) => sum + (r.usd ?? 0), 0)
export const latestOf = company => company.rounds[0]
for (const c of companies) {
  c.stage = stageOf(c)
  c.total = totalOf(c)
  c.search = [c.name, c.city, c.country, c.sector, c.desc, ...c.people.map(p => p.name), ...c.rounds.flatMap(r => [...r.lead, ...r.inv])].filter(Boolean).join(' ').toLowerCase()
}

export function money(usd) {
  if (!usd) return '未披露'
  if (usd >= 1000) return `$${(usd / 1000).toFixed(usd >= 10000 ? 1 : 2).replace(/\.?0+$/, '')}B`
  return `$${usd >= 100 ? Math.round(usd) : +usd.toFixed(1)}M`
}
/** The amount as its source states it. Converted values are marked. */
export function amount(round) {
  if (!round.amt) return '未披露'
  const native = /^\D*\$/.test(round.amt)
  return round.usd && !native ? `${round.amt}（约 ${money(round.usd)}）` : round.amt
}
export const month = date => date.replace(/^(\d{4})-(\d{2}).*/, (_, y, m) => `${y} 年 ${+m} 月`)

const AREA = { 硅谷: '旧金山湾区', 旧金山: '旧金山湾区', 圣何塞: '旧金山湾区', 帕洛阿尔托: '旧金山湾区', 森尼韦尔: '旧金山湾区', 埃默里维尔: '旧金山湾区', '剑桥（美国）': '波士顿', 沃特敦: '波士顿', 门罗: '西雅图', 雷德蒙德: '西雅图', 尔湾: '洛杉矶' }
const POINT = { 旧金山湾区: [37.6, -122.2], 波士顿: [42.36, -71.06], 西雅图: [47.61, -122.33], 洛杉矶: [34.05, -118.24] }
export const areas = (() => {
  const map = new Map()
  for (const c of companies) {
    if (!c.city || c.city === c.country) continue
    const name = AREA[c.city] ?? c.city
    const [lat, lon] = POINT[name] ?? [c.lat, c.lon]
    if (!map.has(name)) map.set(name, { name, country: c.country, lat, lon, companies: [] })
    map.get(name).companies.push(c)
  }
  return [...map.values()].sort((a, b) => b.companies.length - a.companies.length)
})()
export const countries = (() => {
  const map = new Map()
  for (const c of companies) map.set(c.country, (map.get(c.country) ?? 0) + 1)
  return [...map].sort((a, b) => b[1] - a[1])
})()

/** Companies, investors, people and their earlier schools or employers. */
export const network = (() => {
  const nodes = new Map(), links = []
  const alias = { 镁伽科技: '镁伽科技' }
  const add = (name, type, data) => {
    const id = alias[name] ?? name
    if (!nodes.has(id)) nodes.set(id, { id, type, data, links: [] })
    return nodes.get(id)
  }
  for (const c of companies) add(c.name, 'company', c)
  const join = (a, b, kind, info) => {
    if (a === b) return
    const old = a.links.find(l => (l.a === b || l.b === b) && l.kind === kind)
    if (old) { old.info.push(info); return }
    const link = { a, b, kind, info: [info] }
    links.push(link); a.links.push(link); b.links.push(link)
  }
  for (const c of companies) for (const r of c.rounds) {
    if (r.kind) continue
    for (const x of r.lead) join(add(x, 'investor'), nodes.get(c.name), '投资', { text: `${month(r.date)}，${r.round || '融资'}，领投`, src: r.src, sn: r.sn })
    for (const x of r.inv) join(add(x, 'investor'), nodes.get(c.name), '投资', { text: `${month(r.date)}，${r.round || '融资'}`, src: r.src, sn: r.sn })
  }
  for (const c of companies) for (const p of c.people) {
    const person = add(p.name, 'person', p)
    join(person, nodes.get(c.name), '任职', { text: p.role, src: p.src, sn: p.sn })
    for (const o of p.past) join(person, add(o, 'org'), '履历', { text: '学习或工作过', src: p.src, sn: p.sn })
  }
  return { nodes, links }
})()
export const TYPES = { company: '公司', investor: '投资方', person: '创始团队', org: '学校与前雇主' }
export const COLORS = { company: '#1b1c22', investor: '#6d4bd8', person: '#009a8e', org: '#c26a12' }
export const other = (link, node) => link.a === node ? link.b : link.a

export function pathBetween(from, to) {
  if (!from || !to || from === to) return null
  const back = new Map([[from, null]]), queue = [from]
  while (queue.length) {
    const node = queue.shift()
    if (node === to) {
      const steps = []
      for (let at = to; at; at = back.get(at)?.node) steps.unshift({ node: at, link: back.get(at)?.link })
      return steps
    }
    for (const link of node.links) {
      const next = other(link, node)
      if (!back.has(next)) { back.set(next, { node, link }); queue.push(next) }
    }
  }
  return null
}
export const topInvestors = [...network.nodes.values()].filter(n => n.type === 'investor')
  .map(node => ({ node, count: node.links.filter(l => l.kind === '投资').length }))
  .sort((a, b) => b.count - a.count || a.node.id.localeCompare(b.node.id))
