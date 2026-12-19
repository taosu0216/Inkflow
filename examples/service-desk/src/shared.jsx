import React from 'react'
import { AlertCircle, ArrowLeft, ArrowUpRight, Check, ChevronRight, Clock3, Search, Wrench } from 'lucide-react'
import './style.css'

export async function call(action, input = {}) {
  if (!window.inkflow?.run) throw new Error('请使用试用站中的公开页面。')
  let result
  try {
    result = await window.inkflow.run('/' + action, input)
  } catch {
    throw new Error('暂时无法连接服务站，请重试。')
  }
  if (result?.error) throw new Error(result.error)
  return result
}

export function Lookup({ busy, onLookup }) {
  const [input, setInput] = React.useState('')
  async function submit(e) {
    e.preventDefault()
    if (!input.trim() || busy) return
    const id = 'RL-' + input.trim().toUpperCase().replace(/^RL[- ]?/, '').replace(/[- ]/g, '')
    if (await onLookup(id)) setInput('')
  }
  return <form className="lookup" role="search" onSubmit={submit}>
    <input aria-label="工单号" placeholder="输入工单号，如 RL-ABCD2345" autoComplete="off" maxLength={20}
      value={input} disabled={busy} onChange={e => setInput(e.target.value)}/>
    <button className="primary" disabled={busy || !input.trim()}><Search size={18}/> 查询</button>
  </form>
}

export const formatTime = value => new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  timeZone: 'Asia/Shanghai', hourCycle: 'h23'
}).format(new Date(value))

export function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return 'RL-' + Array.from(crypto.getRandomValues(new Uint8Array(8)), n => alphabet[n % 32]).join('')
}

export function personal(value) {
  return /[@＠\u0000-\u001f<>]|(?:[0-9０-９][ .＋+()（）－-]*){5}|(?:[零一二三四五六七八九〇幺]){6}|https?:|www\.|地址|电话|手机|微信|邮箱|联系|姓名|身份证|住址|QQ|wechat/i.test(value)
}

function Logo() {
  return <div className="logo" aria-label="轮迹单车 RIMLINE">
    <svg viewBox="0 0 50 41" width="47" height="39" fill="none" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="M15 2h20c12 0 14 14 5 20l-6 3 7 14H27l-8-20h10c5 0 7-7 2-7h-9L11 39H0z"/>
      <path fill="#fc703e" d="M41 27h9l-5 12z"/>
    </svg>
    <span>轮迹单车<small>RIMLINE</small></span>
  </div>
}

export function Header({ page, onBook, onTrace }) {
  const workshop = page === 'workshop'
  return <header className="top">
    <div className="wrap nav">
      <Logo />
      {!workshop && <nav aria-label="顾客服务">
        <button aria-current={page === 'book' ? 'page' : undefined} onClick={onBook}>维修开单</button>
        <button aria-current={page === 'trace' ? 'page' : undefined} onClick={onTrace}>查工单</button>
      </nav>}
      <button className="work-link" onClick={() => window.inkflow.openPage(workshop ? 'index.html' : 'workshop.html')}>
        {workshop ? <><ArrowLeft size={17}/> 返回顾客页</> : <><Wrench size={16}/> 技师工作台 <ArrowUpRight size={15}/></>}
      </button>
    </div>
  </header>
}

export function Footer() {
  return <footer className="wrap footer">
    <span>轮迹单车 · 维修服务站</span>
    <span>公开演示，仅用虚构车况，不收款。</span>
  </footer>
}

export function Hint({ children, action, label = '重新加载' }) {
  return <div className="warning" role="alert"><AlertCircle size={18}/><span>{children}</span>
    {action && <button onClick={action}>{label}</button>}</div>
}
export function Loading() {
  return <div className="loading" role="status"><span/> 正在读取服务站数据…</div>
}

export function Bill({ quote }) {
  return <>
    <div className="lines">
      {quote.items.map(item => <div key={item.id}>
        <span>{item.name}</span><span>¥{item.price}</span>
      </div>)}
    </div>
    <div className="total">
      <div>预计费用<small><Clock3 size={14}/> 预计工时 {quote.minutes} 分钟</small></div>
      <strong><span>¥</span>{quote.total}</strong>
    </div>
  </>
}

export function Timeline({ ticket, stages }) {
  return <ol className="timeline" aria-label="维修进度">
    {stages.map((stage, i) => <li key={stage} className={i <= ticket.stage ? 'done' : ''} aria-current={i === ticket.stage ? 'step' : undefined}>
      <span>{i <= ticket.stage ? <Check size={17} strokeWidth={3}/> : i + 1}</span>
      <b>{stage}</b>
      <small>{ticket.times[i] ? formatTime(ticket.times[i]) : '—'}</small>
    </li>)}
  </ol>
}

export function Vehicle({ ticket }) {
  return <dl className="vehicle">
    <div><dt>车型</dt><dd>{ticket.bike}</dd></div>
    <div><dt>检查结果</dt><dd>{ticket.note}</dd></div>
  </dl>
}

export function Stage({ ticket, stages }) {
  return <span className={'stage stage-' + ticket.stage}><i/>{stages[ticket.stage]}</span>
}

export function Recent({ ids, onPick, disabled }) {
  return ids.length ? <div className="recent">
    <h3>本机看过的工单</h3>
    {ids.map(id => <button key={id} disabled={disabled} onClick={() => onPick(id)}>{id}<ChevronRight size={16}/></button>)}
  </div> : null
}
