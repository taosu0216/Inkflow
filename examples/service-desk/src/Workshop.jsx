import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, CheckCircle2, ChevronRight, ClipboardList, LockKeyhole, RefreshCw, Search, Wrench, X } from 'lucide-react'
import { Bill, call, Footer, formatTime, Header, Hint, Loading, Lookup, Stage, Timeline, Vehicle } from './shared'

function Workshop() {
  const [data, setData] = useState(null)
  const [denied, setDenied] = useState(false)
  const [filter, setFilter] = useState(-1)
  const [search, setSearch] = useState('')
  const [choice, setChoice] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function checkAccess() {
    const actor = await window.inkflow.actor()
    const allowed = actor?.member && ['edit', 'owner'].includes(actor.role)
    setDenied(!allowed)
    if (!allowed) setData(null)
    return allowed
  }

  async function load(fresh = false) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (!await checkAccess()) return
      setData(await call('workshop'))
      if (fresh) setMessage('列表已刷新。')
    } catch {
      setData(null)
      setError('无法读取工作台，请检查网络和店员身份。')
    }
    finally { setBusy(false) }
  }
  useEffect(() => { load() }, [])
  async function lookup(id) {
    setBusy(true)
    setError('')
    try {
      await call('lookup', { id })
      window.inkflow.openPage('index.html')
      return true
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function advance(ticket) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await call('advance', { id: ticket.id, version: ticket.version })
      setData(prev => ({ ...prev, tickets: prev.tickets.map(item => item.id === ticket.id ? result.ticket : item) }))
      setFilter(-1)
      setChoice(ticket.id)
      setMessage(ticket.id + ' 已更新为“' + data.stages[result.ticket.stage] + '”。')
    } catch (err) {
      if (await checkAccess().catch(() => false)) setError(err.message)
      else {
        setData(null)
        setError('无法确认店员身份，请重新加载。')
      }
    }
    finally { setBusy(false) }
  }
  const match = search.trim().toUpperCase().replace(/[ -]/g, '')
  const rows = (data?.tickets || []).filter(ticket =>
    (filter === -1 || ticket.stage === filter) &&
    (ticket.id.replace('-', '').includes(match) || ticket.bike.toUpperCase().replace(/[ -]/g, '').includes(match)))
  const current = rows.find(ticket => ticket.id === choice) ?? rows[0]
  function choose(id) {
    setChoice(id)
    setMessage('')
    if (window.matchMedia('(max-width: 820px)').matches) {
      document.getElementById('detail')?.scrollIntoView({ block: 'start' })
    }
  }
  return <>
    <Header page="workshop"/>
    <main className="wrap shop">
      <div className="title-row">
        <div><div className="eyebrow"><i/> WORKSHOP</div><h1>技师工作台</h1></div>
        {data && <button className="outline" disabled={busy} onClick={() => load(true)}><RefreshCw size={16}/> 刷新列表</button>}
      </div>
      {denied ? <section className="panel empty restricted">
        <LockKeyhole size={34}/>
        <h2>工作台仅供有编辑权限的店员使用</h2>
        <p>店员可以查看工单列表、更新进度。顾客请输入工单号，查看这辆车的维修进度和报价。</p>
        <Lookup busy={busy} onLookup={lookup}/>
        {error && <Hint>{error}</Hint>}
      </section> : !data && (error ? <Hint action={load}>{error}</Hint> : <Loading/>)}
      {data && <>
        <p className="notice">本页仅供有编辑权限的店员使用。顾客点击「刷新进度」可查看新进度。</p>
        <div className="filters">
          {['全部', ...data.stages].map((name, i) =>
            <button key={name} aria-pressed={filter === i-1} onClick={() => { setFilter(i-1); setChoice(''); setMessage('') }}>
              {name} <b>{data.tickets.filter(row => i === 0 || row.stage === i - 1).length}</b>
            </button>)}
        </div>
        <div className="layout work-layout">
          <section className="panel work-list">
            <div className="search">
              <Search size={18}/><input aria-label="搜索工单号或车型" maxLength={30} placeholder="搜索工单号或车型" autoComplete="off" value={search} onChange={e => { setSearch(e.target.value); setChoice(''); setMessage('') }}/>
              {search && <button onClick={() => setSearch('')} aria-label="清空搜索"><X size={17}/></button>}
            </div>
            {!rows.length ? <div className="empty"><ClipboardList size={32}/>
              {data.tickets.length ? '没有匹配的工单。' : '还没有工单。顾客开单后，请刷新列表。'}</div> :
              <div className="rows">{rows.map(ticket =>
                <button key={ticket.id} aria-pressed={ticket.id === current?.id} onClick={() => choose(ticket.id)}>
                  <span><strong>{ticket.id}</strong><Stage ticket={ticket} stages={data.stages}/></span>
                  <span>{ticket.bike}<ChevronRight size={17}/></span>
                  <small>{formatTime(ticket.created)} · {ticket.items.length} 项服务 · ¥{ticket.total}</small>
                </button>)}</div>}
          </section>
          <section id="detail" className="panel ticket-details">
            {error && <Hint action={() => load(true)} label="刷新列表">{error}</Hint>}
            {message && <div role="status" className="success"><CheckCircle2 size={18}/>{message}</div>}
            {current ? <>
              <div className="detail-head"><h2 className="code">{current.id}</h2><Stage ticket={current} stages={data.stages}/></div>
              <Timeline ticket={current} stages={data.stages}/>
              <Vehicle ticket={current}/>
              <h3><Wrench size={17}/> 维修项目</h3>
              <Bill quote={current}/>
              {current.stage < data.stages.length - 1 ?
                <button className="primary" disabled={busy} onClick={() => advance(current)}>更新为“{data.stages[current.stage + 1]}” <ArrowRight size={18}/></button> :
                <div className="success"><CheckCircle2 size={18}/> 车辆已取走，工单完成。</div>}
            </> : <div className="empty"><Wrench size={30}/>选择工单查看详情</div>}
          </section>
        </div>
      </>}
    </main>
    <Footer />
  </>
}

createRoot(document.getElementById('root')).render(<Workshop/>)
