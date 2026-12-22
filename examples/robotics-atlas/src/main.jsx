import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Bookmark, Columns3, X } from 'lucide-react'
import { byName, network } from './model.js'
import { useLists } from './store.js'
import { Overview } from './Overview.jsx'
import { Directory } from './Directory.jsx'
import { Network } from './Network.jsx'
import { CompanyPanel, SavedPanel, ComparePanel } from './Panels.jsx'
import './app.css'

const TABS = [['overview', '行业全景'], ['directory', '公司图谱'], ['network', '关系网络']]

function App() {
  const [tab, setTab] = useState('overview')
  const [panel, setPanel] = useState(null)
  const [sector, setSector] = useState('')
  const [focus, setFocus] = useState(null)
  const opener = useRef(null), body = useRef(null)
  const { lists, toggle, notice, clearNotice } = useLists()
  const open = useCallback(next => {
    if (!panel) opener.current = document.activeElement
    setPanel(next)
  }, [panel])
  const close = useCallback(() => { setPanel(null); opener.current?.focus?.({ preventScroll: true }) }, [])
  const go = next => { setTab(next); window.scrollTo({ top: 0 }) }
  const explore = name => { if (network.nodes.has(name)) { setFocus({ name }); setPanel(null); go('network') } }
  const company = name => open({ kind: 'company', name })
  useEffect(() => {
    if (!panel) return
    body.current?.focus({ preventScroll: true })
    const key = e => { if (e.key === 'Escape') close() }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [panel, close])
  useEffect(() => { if (!notice) return; const t = setTimeout(clearNotice, 4000); return () => clearTimeout(t) }, [notice])
  const shared = { lists, toggle, company, explore }
  const label = panel?.kind === 'company' ? panel.name : panel?.kind === 'saved' ? '我的收藏' : '公司对比'
  return <>
    <header className="top">
      <strong className="brand">机器人行业地图</strong>
      <nav aria-label="页面">{TABS.map(([id, name]) =>
        <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}>{name}</button>)}</nav>
      <div className="mine">
        <button aria-label={`我的收藏，${lists.saved.length} 家`} onClick={() => open({ kind: 'saved' })}><Bookmark size={16} /><span>收藏</span><b>{lists.saved.length}</b></button>
        <button aria-label={`公司对比，${lists.compare.length} 家`} onClick={() => open({ kind: 'compare' })}><Columns3 size={16} /><span>对比</span><b>{lists.compare.length}</b></button>
      </div>
    </header>
    <main>
      {tab === 'overview' && <Overview {...shared} openSector={name => { setSector(name); go('directory') }} />}
      {tab === 'directory' && <Directory {...shared} sector={sector} setSector={setSector} />}
      {tab === 'network' && <Network {...shared} focus={focus} />}
    </main>
    <footer>
      <p>收录 140 家公司，资料截至 2026 年 11 月底。海外公司取自 F-Prime Capital 的 Robotics Roundup 月报，中国公司取自 36氪、新浪财经、腾讯新闻等报道。每笔融资都附原文链接。</p>
      <p>这是一份挑选过的名单，不代表整个行业。人民币按 1 美元兑 6.8 元、欧元按 1.16 美元换算。「数亿元」等模糊金额不计入合计。原文没写的内容标为「未查到」。</p>
    </footer>
    {panel && <aside className={`panel ${panel.kind}`} role="dialog" aria-label={label} tabIndex={-1} ref={body} key={panel.kind + (panel.name ?? '')}>
      <button className="close" aria-label="关闭" onClick={close}><X size={18} /></button>
      {panel.kind === 'company' && <CompanyPanel c={byName.get(panel.name)} {...shared} />}
      {panel.kind === 'saved' && <SavedPanel {...shared} />}
      {panel.kind === 'compare' && <ComparePanel {...shared} />}
    </aside>}
    <div className="notice" role="status">{notice && <span>{notice}</span>}</div>
  </>
}
createRoot(document.getElementById('root')).render(<App />)
