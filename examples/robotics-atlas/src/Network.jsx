import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, LocateFixed, Minus, Plus, Search, X } from 'lucide-react'
import { COLORS, companies, network, other, pathBetween, topInvestors, TYPES } from './model.js'
import { Bars } from './Overview.jsx'
import { Source } from './Panels.jsx'

const all = [...network.nodes.values()]
const EXAMPLES = [['NVIDIA', '智平方'], ['Brett Adcock', 'Skild AI'], ['清华大学', 'Google DeepMind']].filter(([a, b]) => pathBetween(network.nodes.get(a), network.nodes.get(b)))
const radius = n => n.type === 'company' ? 5 + Math.min(4, Math.sqrt(n.links.length) * .6) : n.type === 'person' ? 4 : 3.5 + Math.min(9, n.links.length * .7)
const spot = new Map()

/** Place new nodes beside a neighbour, then let the forces settle. */
function settle(nodes, links, ticks, heat = 1) {
  nodes.forEach((n, i) => {
    if (spot.has(n)) return
    const near = n.links.map(l => spot.get(other(l, n))).find(Boolean), a = i * 2.39996, r = near ? 30 : 16 * Math.sqrt(i + 1)
    spot.set(n, { x: (near?.x ?? 0) + Math.cos(a) * r, y: (near?.y ?? 0) + Math.sin(a) * r, vx: 0, vy: 0 })
  })
  const p = nodes.map(n => spot.get(n)), size = nodes.map(radius)
  const index = new Map(nodes.map((n, i) => [n, i])), pairs = links.map(l => [index.get(l.a), index.get(l.b)])
  const degree = new Float32Array(nodes.length); for (const [a, b] of pairs) { degree[a]++; degree[b]++ }
  for (let t = 0; t < ticks; t++) {
    const cool = heat * (1 - t / ticks) ** 1.2 + .01
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      let dx = p[i].x - p[j].x, dy = p[i].y - p[j].y, d = dx * dx + dy * dy
      if (d > 90000) continue
      if (d < 1) { dx = (i % 3) - 1 || .5; dy = .5; d = 1 }
      const gap = size[i] + size[j] + 9, f = (520 / d + (d < gap * gap ? .5 : 0)) * cool
      const k = f / Math.sqrt(d)
      p[i].vx += dx * k; p[i].vy += dy * k; p[j].vx -= dx * k; p[j].vy -= dy * k
    }
    for (const [a, b] of pairs) {
      const dx = p[b].x - p[a].x, dy = p[b].y - p[a].y, d = Math.hypot(dx, dy) || 1
      const f = (d - 52) / d * cool * .8 / Math.min(degree[a], degree[b])
      p[a].vx += dx * f; p[a].vy += dy * f; p[b].vx -= dx * f; p[b].vy -= dy * f
    }
    for (const q of p) { q.vx -= q.x * .007 * cool; q.vy -= q.y * .019 * cool; q.x += q.vx = Math.max(-24, Math.min(24, q.vx * .72)); q.y += q.vy = Math.max(-24, Math.min(24, q.vy * .72)) }
  }
}

export function Network({ company, focus }) {
  const [types, setTypes] = useState({ company: true, investor: true, person: true, org: true })
  const [single, setSingle] = useState(false)
  const [selected, setSelected] = useState(null), [ends, setEnds] = useState([null, null])
  const canvas = useRef(null), view = useRef({ x: 0, y: 0, k: 1 }), paint = useRef(() => {}), fit = useRef(() => {})
  const path = useMemo(() => pathBetween(...ends), [ends])
  const missing = ends[0] && ends[1] && !path

  const visible = useMemo(() => {
    const keep = new Set(all.filter(n => types[n.type] && (single || n.type === 'company' || n.type === 'person' || n.links.length > 1)))
    for (const n of [...keep]) if (!n.links.some(l => keep.has(other(l, n)))) keep.delete(n)
    if (selected) { keep.add(selected); for (const l of selected.links) keep.add(other(l, selected)) }
    for (const s of path ?? []) keep.add(s.node)
    const nodes = [...keep], links = network.links.filter(l => keep.has(l.a) && keep.has(l.b))
    settle(nodes, links, spot.size === 0 ? 260 : nodes.every(n => spot.has(n)) ? 0 : 60, spot.size ? .5 : 1)
    return { nodes, links, keep }
  }, [types, single, selected, path])
  const loose = companies.filter(c => !visible.keep.has(network.nodes.get(c.name))).length

  const select = node => { setSelected(node); setEnds([null, null]) }
  useEffect(() => { if (focus) select(network.nodes.get(focus.name)) }, [focus])

  useEffect(() => {
    const el = canvas.current, ctx = el.getContext('2d')
    let hover = null, drag = null, moved = false, frame = 0
    const steps = new Set(path?.map(s => s.node)), wires = new Set(path?.map(s => s.link).filter(Boolean))
    const near = new Set(selected ? [selected, ...selected.links.map(l => other(l, selected))] : [])
    const draw = () => {
      frame = 0
      const { width: w, height: h } = el.getBoundingClientRect(), dpr = Math.min(3, devicePixelRatio || 1), v = view.current
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h)
      const sx = x => w / 2 + v.x + x * v.k, sy = y => h / 2 + v.y + y * v.k
      const hot = hover && !path ? new Set([hover, ...hover.links.map(l => other(l, hover))]) : null
      const lit = path ? steps : hot ?? (selected ? near : null)
      const center = path ? null : hover ?? selected
      for (const pass of [0, 1]) for (const l of visible.links) {
        const on = path ? wires.has(l) : center && (l.a === center || l.b === center)
        if (!!on !== !!pass) continue
        const a = spot.get(l.a), b = spot.get(l.b)
        ctx.strokeStyle = on ? '#6d4bd8' : lit ? '#eeeef2' : '#dcdce3'; ctx.lineWidth = on ? path ? 3 : 1.6 : 1
        ctx.beginPath(); ctx.moveTo(sx(a.x), sy(a.y)); ctx.lineTo(sx(b.x), sy(b.y)); ctx.stroke()
      }
      const s = Math.max(.55, Math.min(1.7, Math.sqrt(v.k)))
      const order = lit ? [...visible.nodes].sort((a, b) => lit.has(a) - lit.has(b)) : visible.nodes
      for (const n of order) {
        const q = spot.get(n), r = radius(n) * s * (n === center || steps.has(n) ? 1.35 : 1)
        ctx.globalAlpha = lit && !lit.has(n) ? .16 : 1; ctx.fillStyle = COLORS[n.type]; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.arc(sx(q.x), sy(q.y), r, 0, 7); ctx.fill(); ctx.stroke()
      }
      ctx.globalAlpha = 1
      const boxes = [], text = [...visible.nodes].filter(n => lit ? lit.has(n) : v.k > 1.5 || n.links.length > (v.k > 1 ? 3 : v.k > .6 ? 4 : 11)).sort((a, b) => (b === center) - (a === center) || b.links.length - a.links.length)
      ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
      for (const n of text) {
        const q = spot.get(n), x = sx(q.x), y = sy(q.y)
        if (x < -20 || y < 0 || x > w || y > h) continue
        const strong = n === center || steps.has(n), r = radius(n) * s * (strong ? 1.35 : 1)
        ctx.font = `${strong ? 600 : 400} ${strong ? 14 : 12}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`
        const tw = ctx.measureText(n.id).width, box = [x + r + 3, y - 8, tw + 5, 16]
        if (box[0] + tw > w) box[0] = x - r - tw - 5
        if (!strong && boxes.some(b => box[0] < b[0] + b[2] && b[0] < box[0] + box[2] && box[1] < b[1] + b[3] && b[1] < box[1] + box[3])) continue
        boxes.push(box); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.strokeText(n.id, box[0], y); ctx.fillStyle = '#1b1c22'; ctx.fillText(n.id, box[0], y)
      }
    }
    const request = () => { frame ||= requestAnimationFrame(draw) }
    paint.current = request
    fit.current = only => {
      const { width: w, height: h } = el.getBoundingClientRect(), ps = (only ?? visible.nodes).map(n => spot.get(n))
      const xs = ps.map(p => p.x).sort((a, b) => a - b), ys = ps.map(p => p.y).sort((a, b) => a - b)
      const [x0, x1, y0, y1] = [xs[0], xs.at(-1), ys[0], ys.at(-1)], k = Math.max(.25, Math.min(only ? 1.8 : 2, (w - (w > 600 ? 150 : 44)) / (x1 - x0 + 1), (h - (w > 600 ? 90 : 150)) / (y1 - y0 + 1)))
      view.current = { k, x: -(x0 + x1) / 2 * k - (w > 600 ? 20 : 0), y: -(y0 + y1) / 2 * k }; request()
    }
    const at = e => {
      const b = el.getBoundingClientRect(), v = view.current, x = (e.clientX - b.left - b.width / 2 - v.x) / v.k, y = (e.clientY - b.top - b.height / 2 - v.y) / v.k
      let best = null, d = (e.pointerType === 'touch' ? 24 : 15) / v.k
      for (const n of visible.nodes) { const q = spot.get(n), g = Math.hypot(q.x - x, q.y - y); if (g < d) { d = g; best = n } }
      return { node: best, x, y }
    }
    const down = e => { if (e.button) return; el.setPointerCapture(e.pointerId); const hit = at(e); drag = { node: hit.node, x: e.clientX, y: e.clientY }; moved = false }
    const move = e => {
      if (!drag) { const n = at(e).node; if (n !== hover) { hover = n; el.style.cursor = n ? 'pointer' : 'grab'; request() } return }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      if (!moved && Math.hypot(dx, dy) < 4) return
      moved = true; drag.x = e.clientX; drag.y = e.clientY
      if (drag.node) { const q = spot.get(drag.node); q.x += dx / view.current.k; q.y += dy / view.current.k } else { view.current.x += dx; view.current.y += dy; el.style.cursor = 'grabbing' }
      request()
    }
    const up = () => { if (drag && !moved) select(drag.node); drag = null; hover = null; el.style.cursor = 'grab'; request() }
    const cancel = () => { drag = null }
    const leave = () => { if (!drag && hover) { hover = null; request() } }
    const wheel = e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const b = el.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * .008), e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2) }
    const listen = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel, pointerleave: leave }
    for (const k in listen) el.addEventListener(k, listen[k])
    el.addEventListener('wheel', wheel, { passive: false })
    const size = new ResizeObserver(request); size.observe(el)
    request()
    return () => { for (const k in listen) el.removeEventListener(k, listen[k]); el.removeEventListener('wheel', wheel); size.disconnect(); cancelAnimationFrame(frame) }
  }, [visible, selected, path])
  useEffect(() => { fit.current(path ? path.map(s => s.node) : selected && selected.links.length ? [selected, ...selected.links.map(l => other(l, selected))] : undefined) }, [path, selected, single])

  function zoom(f, x = 0, y = 0) {
    const v = view.current, k = Math.max(.2, Math.min(5, v.k * f)), g = k / v.k
    view.current = { k, x: x - (x - v.x) * g, y: y - (y - v.y) * g }; paint.current()
  }
  const degree = selected && Object.entries(TYPES).map(([type, name]) => [name, selected.links.filter(l => other(l, selected).type === type)]).filter(([, l]) => l.length)
  return <section className="page network">
    <h1>关系网络</h1>
    <div className="filters">
      <Finder label="查找公司、投资方或人" onPick={select} />
      <div className="legend" role="group" aria-label="显示类型">{Object.entries(TYPES).map(([k, name]) => <label key={k}><input type="checkbox" checked={types[k]} onChange={() => setTypes(t => ({ ...t, [k]: !t[k] }))} /><i style={{ background: COLORS[k] }} />{name}</label>)}</div>
      <label className="check"><input type="checkbox" checked={single} onChange={e => setSingle(e.target.checked)} />显示只连一家的投资方和学校</label>
    </div>
    <div className="graph">
      <div className="stagebox">
        <canvas ref={canvas} role="img" aria-label={`关系图，画出 ${visible.nodes.length} 个节点和 ${visible.links.length} 条连线。可用上方搜索框查找。`} />
        <div className="zoom"><button aria-label="缩小" onClick={() => zoom(1 / 1.35)}><Minus size={16} /></button><button aria-label="看全图" onClick={() => fit.current()}><LocateFixed size={16} /></button><button aria-label="放大" onClick={() => zoom(1.35)}><Plus size={16} /></button></div>
        <p className="hint">点圆点看详情，拖动空白处移动。{loose > 0 && `${loose} 家公司在当前条件下没有连线，图上没有画。`}</p>
      </div>
      <div className="side">
        {selected ? <div className="detail">
          <p className="kind"><i style={{ background: COLORS[selected.type] }} />{TYPES[selected.type]}<button aria-label="取消选择" onClick={() => setSelected(null)}><X size={16} /></button></p>
          <h2>{selected.id}</h2>
          {selected.type === 'company' && <p>{selected.data.desc} <button className="link" onClick={() => company(selected.id)}>公司详情</button></p>}
          {!selected.links.length && <p className="none">原文没有写明投资方或团队，暂时没有连线。</p>}
          {degree.map(([name, links]) => <section key={name}><h3>{name}<span>{links.length}</span></h3><ul className="links">{links.map((l, i) => <li key={i}>
            <button className="link" onClick={() => select(other(l, selected))}>{other(l, selected).id}</button>
            {l.info.map((x, j) => <p key={j}>{x.text} <Source href={x.src}>{x.sn}</Source></p>)}
          </li>)}</ul></section>)}
        </div> : <>
          <section className="route">
            <h2>找两者的联系</h2>
            <Finder key={'a' + ends[0]?.id} label="从谁开始" value={ends[0]?.id} onPick={n => setEnds(e => [n, e[1]])} />
            <Finder key={'b' + ends[1]?.id} label="到谁结束" value={ends[1]?.id} onPick={n => setEnds(e => [e[0], n])} />
            {!ends[0] && !ends[1] && <p className="try">试试 {EXAMPLES.map(e => <button className="link" key={e[0]} onClick={() => setEnds(e.map(n => network.nodes.get(n)))}>{e[0]} 到 {e[1]}</button>)}</p>}
            {missing && <p className="none">在收录的资料里，两者之间没有联系。</p>}
            {path && <><ol className="path">{path.map((s, i) => <li key={s.node.id}>{i > 0 && <p><ArrowRight size={13} aria-hidden="true" />{s.link.kind}：{s.link.info[0].text} <Source href={s.link.info[0].src}>{s.link.info[0].sn}</Source></p>}<button onClick={() => select(s.node)}><i style={{ background: COLORS[s.node.type] }} />{s.node.id}</button></li>)}</ol>
              <button className="link" onClick={() => setEnds([null, null])}>清除路径</button></>}
          </section>
          {!path && <section><h2>各投资方投了几家</h2><Bars rows={topInvestors.slice(0, 12).map(i => [i.node.id, i.count])} unit="家" pick={n => select(network.nodes.get(n))} /></section>}
        </>}
      </div>
    </div>
  </section>
}

function Finder({ label, onPick, value = '' }) {
  const [text, setText] = useState(value), [open, setOpen] = useState(false), [at, setAt] = useState(0)
  const id = useMemo(() => 'f' + Math.random().toString(36).slice(2), [])
  const word = text.trim().toLowerCase()
  const found = useMemo(() => word ? all.filter(n => n.id.toLowerCase().includes(word)).sort((a, b) => b.id.toLowerCase().startsWith(word) - a.id.toLowerCase().startsWith(word) || b.links.length - a.links.length).slice(0, 8) : [], [word])
  const pick = n => { if (!n) return; setOpen(false); setText(value === undefined ? '' : n.id); onPick(n) }
  return <div className="finder" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <label className="search"><Search size={16} aria-hidden="true" /><input role="combobox" aria-expanded={open && found.length > 0} aria-controls={id} aria-activedescendant={open && found[at] ? id + at : undefined} aria-label={label} placeholder={label} value={text}
      onChange={e => { setText(e.target.value); setOpen(true); setAt(0) }} onFocus={() => setOpen(true)}
      onKeyDown={e => { if (e.nativeEvent.isComposing) return; if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(found.length - 1, i + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(0, i - 1)) } if (e.key === 'Enter') pick(found[at]); if (e.key === 'Escape') setOpen(false) }} /></label>
    {open && word && word !== value.toLowerCase() && <ul role="listbox" id={id}>{found.length ? found.map((n, i) => <li key={n.id} id={id + i} role="option" aria-selected={i === at} onPointerDown={e => e.preventDefault()} onClick={() => pick(n)} onPointerEnter={() => setAt(i)}><i style={{ background: COLORS[n.type] }} />{n.id}<small>{TYPES[n.type]}</small></li>) : <li className="empty">没有找到「{text.trim()}」</li>}</ul>}
  </div>
}
