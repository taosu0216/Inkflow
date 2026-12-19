import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight, ArrowDown, Bike, Check, CheckCircle2, CircleDot, ClipboardCheck,
  Cog, Disc3, Link, Plus, ReceiptText, RefreshCw, ShieldCheck, Sparkles, Target, Timer
} from 'lucide-react'
import { Bill, call, Footer, formatTime, Header, Hint, Loading, Lookup, makeCode, personal, Recent, Stage, Timeline, Vehicle } from './shared'
import Scene from './Scene'

const serviceIcons = { brakes: Disc3, drive: Cog, chain: Link, tire: CircleDot, wheel: Target, check: ClipboardCheck }
const bikeTypes = ['通勤车', '公路车', '山地车', '折叠车']
const zero = { items: [], total: 0, minutes: 0 }

function useQuote(ids) {
  const selection = ids.join(',')
  const [reply, setReply] = useState({})
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let active = true
    if (selection) {
      call('quote', { ids: selection.split(',') }).then(quote => {
        if (active) setReply({ selection, quote })
      }).catch(error => {
        if (active) setReply({ selection, error: error.message })
      })
    }
    return () => { active = false }
  }, [selection, version])
  if (!selection) return { quote: zero }
  if (reply.selection !== selection) return { loading: true }
  return { ...reply, retry: () => { setReply({}); setVersion(x => x + 1) } }
}

function Booking({ services, onCreated }) {
  const [ids, setIds] = useState([])
  const [bike, setBike] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const draft = useRef({})
  const bikeInput = useRef(null)
  const noteInput = useRef(null)
  const choices = useRef(null)
  const quoteBox = useRef(null)
  const { quote, loading, error: quoteError, retry } = useQuote(ids)

  function select(id) {
    setError('')
    setIds(prev => prev.includes(id) ? prev.filter(key => key !== id) : [...prev, id])
  }
  function example() {
    setIds(['brakes', 'chain'])
    setBike('公路车 R3')
    setNote('后刹偏软，链条积灰。')
    setError('')
  }
  function warn(text, field) {
    setError(text)
    field.current.focus({ preventScroll: true })
    field.current.scrollIntoView({ block: 'center' })
  }
  async function create() {
    if (busy || loading || quoteError) return
    if (!ids.length) return warn('请选择至少一项维修服务。', choices)
    if (!bike.trim()) return warn('请填写车型。', bikeInput)
    if (personal(bike)) return warn('请只填虚构车型，去掉联系方式等个人信息。', bikeInput)
    if (!note.trim()) return warn('请填写检查结果。', noteInput)
    if (personal(note)) return warn('请只填一行虚构车况，去掉联系方式等个人信息。', noteInput)
    setBusy(true)
    setError('')
    const input = { ids, bike: bike.trim(), note: note.trim() }
    const signature = JSON.stringify(input)
    if (draft.current.signature !== signature) draft.current = { signature, id: makeCode() }
    try {
      onCreated(await call('create', { ...input, id: draft.current.id }))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <section className="hero">
      <Scene/>
      <div className="hero-copy">
        <div className="eyebrow"><i/> RIMLINE &nbsp;/&nbsp; BIKE SERVICE</div>
        <h1>单车维修开单</h1>
        <p>选好项目，填上车况，就能查看报价、生成工单。</p>
      </div>
    </section>
    <div className="layout booking">
      <div className="column">
        <section className="panel" tabIndex={-1} ref={choices} aria-labelledby="choose">
          <div className="panel-top">
            <h2 id="choose"><span className="num">01</span> 选择维修项目</h2>
            <button className="example" onClick={example} disabled={busy}><Sparkles size={15}/> 填入示例</button>
          </div>
          <div className="services">
            {services.map(item => {
              const Icon = serviceIcons[item.id] || ClipboardCheck
              const selected = ids.includes(item.id)
              return <button key={item.id} onClick={() => select(item.id)} aria-pressed={selected} disabled={busy}>
                <span className="item-icon"><Icon size={21} strokeWidth={1.8}/></span>
                <span className="check">{selected ? <Check size={13} strokeWidth={3.5}/> : <Plus size={15}/>}</span>
                <b>{item.name}</b>
                <small>{item.detail}</small>
                <span className="rate">¥{item.price}<small> / {item.minutes} 分钟</small></span>
              </button>
            })}
          </div>
          {!ids.length && error && <Hint>{error}</Hint>}
        </section>
        <section className="panel diagnosis" aria-labelledby="conditions">
          <h2 id="conditions"><span className="num">02</span> 填写车况</h2>
          <p className="privacy"><ShieldCheck size={17}/>公开演示，请勿填写姓名、联系方式或地址。</p>
          <label htmlFor="bike"><Bike size={18}/> 车型</label>
          <input id="bike" ref={bikeInput} maxLength={24} autoComplete="off" placeholder="如 公路车 R3" value={bike} disabled={busy} onChange={e => { setBike(e.target.value); setError('') }}/>
          <div className="chips">{bikeTypes.map(type => <button key={type} disabled={busy} aria-pressed={bike === type} onClick={() => { setBike(type); setError('') }}>{type}</button>)}</div>
          <label htmlFor="note"><ClipboardCheck size={18}/> 检查结果 <small>{note.length} / 64</small></label>
          <textarea id="note" ref={noteInput} rows={3} maxLength={64} autoComplete="off" placeholder="如 后刹偏软，链条有异响。" value={note} disabled={busy} onChange={e => { setNote(e.target.value.replace(/[\r\n]/g, ' ')); setError('') }}/>
          {!!ids.length && error && <Hint>{error}</Hint>}
        </section>
      </div>
      <aside className="panel quote" ref={quoteBox} aria-label="报价明细">
        <div className="panel-top"><h2><ReceiptText size={21}/> 报价明细</h2><span className="count">{ids.length} 项</span></div>
        <div aria-live="polite" aria-busy={!!loading}>
          {loading ? <Loading/> : quoteError ? <Hint action={retry} label="重算">{quoteError}</Hint> : <>
            {!ids.length && <div className="empty-bill"><Bike size={45} strokeWidth={1.4}/><span>选好维修项目，就能看到费用明细</span></div>}
            <Bill quote={quote}/>
          </>}
        </div>
        <button className="primary" disabled={busy || loading || !!quoteError} onClick={create}>
          {busy ? '正在生成…' : '生成工单'} <ArrowRight size={19}/>
        </button>
        <p className="fine">报价含工时与常规耗材，演示工单无需付款。</p>
      </aside>
      <div className="mobile-cart">
        <button aria-label="查看报价明细" onClick={() => quoteBox.current.scrollIntoView({ block: 'center' })}>
          <strong>{quote ? '¥' + quote.total : '…'}</strong> {ids.length} 项明细 <ArrowDown size={15}/>
        </button>
        <button className="primary" disabled={busy || loading || !!quoteError} onClick={create}>{busy ? '正在生成…' : '生成工单'} <ArrowRight size={18}/></button>
      </div>
    </div>
  </>
}

function Tracking({ data, setData, created, onBook }) {
  const { ticket, stages, recent } = data
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState(created ? '工单已生成，请保存工单号。' : '')
  async function lookup(id, refresh = false) {
    if (busy) return
    setMessage('')
    setBusy(true)
    setError('')
    try {
      const result = await call('lookup', { id })
      setData(prev => ({ ...prev, ...result }))
      setMessage(refresh ? '进度已刷新。' : '')
      return true
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <>
    <div className="title-row">
      <div><div className="eyebrow"><i/> SERVICE TICKET</div><h1>查工单</h1></div>
      <button className="outline" onClick={onBook}><Plus size={17}/> 再开一单</button>
    </div>
    <div className="layout">
      <div className="column">
        <section className="panel">
          <Lookup busy={busy} onLookup={lookup}/>
          {error && <Hint>{error}</Hint>}
          {message && <div role="status" className="success"><CheckCircle2 size={18}/>{message}</div>}
          {ticket && !error ? <>
            <div className="detail-head">
              <div><span className="tag">工单号</span><h2 className="code">{ticket.id}</h2></div>
              <Stage ticket={ticket} stages={stages}/>
            </div>
            <Timeline ticket={ticket} stages={stages}/>
            <div className="refresh-line">
              <small><Timer size={15}/> 开单时间 {formatTime(ticket.created)}</small>
              <button className="text-btn" disabled={busy} onClick={() => lookup(ticket.id, true)}><RefreshCw size={15}/> 刷新进度</button>
            </div>
            <Vehicle ticket={ticket}/>
          </> : !error && <div className="empty"><ReceiptText size={35}/><b>用工单号查看进度</b><p>开单后，这里会显示维修进度和报价明细。</p></div>}
        </section>
        <Recent ids={recent} onPick={lookup} disabled={busy}/>
      </div>
      {ticket && !error && <aside className="panel quote"><h2><ReceiptText size={21}/> 报价明细</h2><Bill quote={ticket}/><p className="fine">公开演示，无需付款。</p></aside>}
    </div>
  </>
}

function App() {
  const [data, setData] = useState(null)
  const [page, setPage] = useState(null)
  const [created, setCreated] = useState(false)
  const [bootError, setBootError] = useState('')
  async function load() {
    setBootError('')
    try {
      const start = await call('start')
      setData(start)
      setPage(current => current ?? (start.ticket ? 'trace' : 'book'))
    } catch (err) { setBootError(err.message) }
  }
  useEffect(() => { load() }, [])
  function book() {
    if (page === 'book') return
    setPage('book')
    setCreated(false)
    call('clear').catch(() => {})
    window.scrollTo(0, 0)
  }
  function handleCreated(result) {
    setData(old => ({ ...old, ...result }))
    setCreated(true)
    setPage('trace')
    window.scrollTo(0, 0)
  }
  return <>
    <Header page={page || 'book'} onBook={book} onTrace={() => { setPage('trace'); window.scrollTo(0, 0) }}/>
    <main className="wrap">
      {bootError ? <Hint action={load}>{bootError}</Hint> : !data ? <Loading/> :
        page === 'book' ? <Booking services={data.services} onCreated={handleCreated}/> :
          <Tracking data={data} setData={setData} onBook={book} created={created}/>}
    </main>
    <Footer/>
  </>
}

createRoot(document.getElementById('root')).render(<App/>)
