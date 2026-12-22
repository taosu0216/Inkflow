import { useState, type FormEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { workspaceApi as api } from '../workspace-api'
import { blank, said, useApproval, type Ability, type Service, type Step } from './api'
import { ServiceIcon } from './icons'
import './connect.css'

type Props = {
  services: Service[]; canShare: boolean; workspace: string; open?: string; show: (id?: string) => void
  reload: () => Promise<void>
  /** Only beside a web page or app, which calls operations from its own code. */
  allow?: { allowed: (ability: Ability) => boolean; use: (ability: Ability) => Promise<void> }
}

function Abilities({ title, list, children }: { title: string; list: Ability[]; children: (ability: Ability) => React.ReactNode }) {
  const [all, expand] = useState(false)
  if (!list.length) return null
  return <div className="ink-abilities" role="group" aria-label={title}>
    <h4>{title}<small>{list.length}</small></h4>
    <ul>{(all ? list : list.slice(0, 6)).map(ability => <li key={ability.id}>
      <span title={ability.description || ability.name}>{ability.title}</span>
      {children(ability)}
    </li>)}</ul>
    {list.length > 6 && <button type="button" className="ink-quiet" aria-expanded={all} onClick={() => expand(!all)}>{all ? '收起' : '全部 ' + list.length + ' 项'}</button>}
  </div>
}

function Account({ service, canShare, workspace, open, show, reload, allow }: Omit<Props, 'services' | 'open'> & { service: Service; open: boolean }) {
  const [busy, work] = useState('')
  const [error, report] = useState('')
  const [asking, confirm] = useState<'share' | 'disconnect'>()
  const [key, enter] = useState('')
  const approval = useApproval(() => void reload(), report)

  async function act(label: string, task: () => Promise<unknown>) {
    work(label)
    report('')
    confirm(undefined)
    try {
      await task()
      await reload()
    } catch (problem) { report(said(problem)) } finally { work('') }
  }
  function signIn() {
    const popup = blank()
    void act('signin', async () => {
      try {
        const next = await api<Step>('services/' + service.id + '/signin', 'POST', {})
        if (next.state === 'approve') approval.follow(next, popup)
        else popup?.close()
      } catch (problem) { popup?.close(); throw problem }
    })
  }
  function replaceKey(event: FormEvent) {
    event.preventDefault()
    void act('signin', async () => { await api('services/' + service.id + '/signin', 'POST', { values: { key } }); enter('') })
  }
  const share = (shared: boolean) => void act('share', () => api('services/' + service.id, 'PATCH', { workspace, shared }))
  const reads = service.actions.filter(item => item.reads), writes = service.actions.filter(item => !item.reads)
  const use = (ability: Ability) => allow && <button type="button" className="ink-quiet" disabled={!!busy || allow.allowed(ability)}
    aria-label={'让这个网页调用' + ability.title} onClick={() => void act(ability.id, () => allow.use(ability))}>{allow.allowed(ability) ? '网页可用' : '给网页用'}</button>
  const who = service.account ?? (service.host && !service.host.includes(service.service) ? service.host : '')

  return <li className="ink-service" data-open={open || undefined}>
    <div className="ink-service-head">
      <button type="button" aria-expanded={open} onClick={() => show(open ? undefined : service.id)}>
        <ServiceIcon service={service.service} name={service.name} />
        <span><strong>{service.name}</strong>
          {service.expired ? <small data-expired="">授权过期了</small> : <small>{[who, service.shared && '空间成员也能用'].filter(Boolean).join(' · ') || '已连接'}</small>}</span>
        <ChevronDown size={16} strokeWidth={1.75} />
      </button>
      {service.expired && service.sign !== 'paste' && <button type="button" className="ink-accent" disabled={!!busy} onClick={signIn}>重新授权</button>}
    </div>
    {service.expired && service.sign === 'paste' && <form className="ink-newkey" onSubmit={replaceKey}>
      <input type="password" required autoComplete="new-password" aria-label={service.name + ' 的新密钥'} placeholder="贴一个新密钥" value={key} onChange={event => enter(event.target.value)} />
      <button type="submit" disabled={!key || !!busy}>换上</button>
    </form>}
    {approval.waiting && <div className="ink-waiting" role="status">
      <p>在打开的页面上点同意。</p>
      <a href={approval.waiting.url} target="_blank" rel="noreferrer noopener">打开授权页</a>
      <button type="button" onClick={approval.cancel}>取消</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    {open && <div className="ink-service-detail">
      {!service.actions.length && <p>还没读到它能做什么。</p>}
      <Abilities title="只读取" list={reads}>{use}</Abilities>
      <Abilities title="会改数据" list={writes}>{ability => <>
        {use(ability)}
        <label><input type="checkbox" checked={ability.agent} disabled={!!busy}
          onChange={event => void act(ability.id, () => api('connections/' + ability.id, 'PATCH', { agent: event.target.checked }))} />AI 助手可用</label>
      </>}</Abilities>
      {(canShare || service.shared) && <label className="ink-switch"><span>给空间成员也用</span>
        <input type="checkbox" role="switch" checked={service.shared || asking === 'share'} disabled={!!busy || !canShare}
          onChange={event => { if (!event.target.checked) { if (asking === 'share') confirm(undefined); else share(false) } else confirm('share') }} />
      </label>}
      {asking === 'share' && <div className="ink-confirm">
        <p>成员会用你的账号查看{writes.length ? '和改动' : ''}数据。</p>
        <button type="button" className="ink-accent" autoFocus onClick={() => share(true)}>打开</button>
        <button type="button" onClick={() => confirm(undefined)}>取消</button>
      </div>}
      {asking === 'disconnect' ? <div className="ink-confirm">
        <p>断开后，用到它的内容会读不到数据。</p>
        <button type="button" className="ink-danger" autoFocus onClick={() => void act('disconnect', () => api('services/' + service.id, 'DELETE'))}>断开</button>
        <button type="button" onClick={() => confirm(undefined)}>取消</button>
      </div> : <div className="ink-service-foot">
        <button type="button" className="ink-quiet" disabled={!!busy} onClick={() => void act('refresh', () => api('services/' + service.id + '/refresh', 'POST', {}))}>{busy === 'refresh' ? '读取中…' : '更新清单'}</button>
        {!service.expired && service.sign === 'approve' && <button type="button" className="ink-quiet" disabled={!!busy} onClick={signIn}>重新授权</button>}
        <button type="button" className="ink-quiet ink-danger" disabled={!!busy} onClick={() => confirm('disconnect')}>断开</button>
      </div>}
    </div>}
  </li>
}

/** Every account this person connected, in any work or space. */
export function Services({ services, open, ...rest }: Props) {
  return <ul className="ink-services">{services.map(service => <Account key={service.id} {...rest} service={service} open={open === service.id} />)}</ul>
}
