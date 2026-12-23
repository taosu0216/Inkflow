import { Busy } from '../shell/Wait'
import { useRef, useState, type FormEvent } from 'react'
import { Pick } from '../shell/Pick'
import { workspaceApi as api } from '../workspace-api'
import { blank, said, useApproval, type Ability, type Service, type Step } from './api'
import { Fields } from './AddService'
import { Grant } from './Grant'
import './connect.css'

/** Signing in again, from the list or from the account's own page. The keyboard then returns to `home`. */
function useRenewal(service: Service, reload: () => Promise<void>, home: () => HTMLElement | null) {
  const [busy, work] = useState('')
  const [error, report] = useState('')
  const approval = useApproval(() => void reload().then(() => home()?.focus()), report)

  async function act(label: string, task: () => Promise<unknown>) {
    work(label)
    report('')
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
  const notices = <>
    {approval.waiting && <div className="ink-waiting" role="status">
      <p>在打开的页面上点同意。</p>
      <a href={approval.waiting.url} target="_blank" rel="noreferrer noopener">打开授权页</a>
      <button type="button" onClick={approval.cancel}>取消</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </>
  return { busy, act, signIn, notices }
}

export const accountOf = (service: Service) => service.account ?? (service.host && !service.host.includes(service.service) ? service.host : '')

type PageProps = {
  service: Service; canShare: boolean; alone: boolean; workspace: string; reload: () => Promise<void>
  /** Opens the page of a further account once it is connected. */
  enter: (id: string) => void
  /** Only beside a web page or app, which calls operations from its own code. */
  allow?: { allowed: (ability: Ability) => boolean; use: (ability: Ability) => Promise<void> }
}

export function ServicePage({ service, canShare, alone, workspace, reload, enter, allow }: PageProps) {
  const page = useRef<HTMLDivElement>(null)
  const { busy, act, signIn, notices } = useRenewal(service, reload, () => page.current)
  const [failed, report] = useState('')
  const another = useApproval(id => void reload().then(() => { if (id) enter(id) }), report)
  const [asking, confirm] = useState<'share' | 'disconnect'>()
  const [values, set] = useState<Record<string, string>>({})
  const [adding, add] = useState(false)
  const who = accountOf(service)
  const writes = service.actions.some(item => !item.reads)
  const share = (shared: boolean) => { confirm(undefined); void act('share', () => api('services/' + service.id, 'PATCH', { workspace, shared })) }
  function replaceKey(event: FormEvent) {
    event.preventDefault()
    void act('signin', async () => { await api('services/' + service.id + '/signin', 'POST', { values }); set({}) })
  }
  function addAccount() {
    report('')
    if (service.sign === 'paste') { set({}); return add(!adding) }
    const popup = blank()
    void act('another', async () => {
      try {
        const next = await api<Step>('services/' + service.id + '/another', 'POST', {})
        if (next.state === 'approve') another.follow(next, popup)
        else popup?.close()
      } catch (problem) { popup?.close(); throw problem }
    })
  }
  function pasteAccount(event: FormEvent) {
    event.preventDefault()
    void act('another', async () => {
      const next = await api<Step>('services/' + service.id + '/another', 'POST', { values })
      if (next.state !== 'connected') return
      await reload()
      enter(next.id)
    })
  }
  const secrets = (submit: (event: FormEvent) => void, label: string) => service.fields
    ? <form className="ink-fields" onSubmit={submit}>
      <Fields fields={service.fields} values={values} set={set} />
      <button type="submit" className="ink-accent" disabled={!!busy}>{label}</button>
    </form>
    : <p>现在读不到要填什么，请稍后再试。</p>
  const web = allow && service.actions.filter(allow.allowed)

  // Stopped already. Only its removal at the source is still to come.
  if (service.closing) return <div className="ink-service-page" ref={page} tabIndex={-1} aria-label={service.name}>
    <p role="status">暂时没能断开，会自动重试。它已经停用了。</p>
  </div>

  return <div className="ink-service-page" ref={page} tabIndex={-1} aria-label={service.name} onKeyDown={event => {
    if (event.key === 'Escape' && asking) { event.preventDefault(); event.stopPropagation(); confirm(undefined) }
  }}>
    {(who || service.expired) && <p className="ink-page-who">{who}{service.expired && <span data-expired="">授权过期了</span>}</p>}
    {service.expired && service.sign !== 'paste' && <button type="button" className="ink-accent" disabled={!!busy} onClick={signIn}>重新授权</button>}
    {service.expired && service.sign === 'paste' && secrets(replaceKey, '换上')}
    {notices}

    {service.actions.length ? <Grant service={service.id} actions={service.actions} reload={reload} /> : <p>还没读到它能做什么。</p>}

    {web && <div className="ink-web">
      <p>这个网页可以调用</p>
      {web.length > 0 && <ul>{web.map(ability => <li key={ability.id}>{ability.title}</li>)}</ul>}
      <Pick label="让网页调用一个操作" value="" empty="添加操作" disabled={!!busy}
        choices={service.actions.filter(item => !allow.allowed(item)).map(item => ({ value: item.id, label: item.title, group: item.reads ? '只读取' : '会改数据' }))}
        change={id => void act('web', () => allow.use(service.actions.find(item => item.id === id)!))} />
    </div>}

    {(canShare && !alone || service.shared) && <label className="ink-share"><span>给空间成员也用</span>
      <input type="checkbox" role="switch" checked={service.shared || asking === 'share'} disabled={!!busy || !canShare}
        onChange={event => { if (!event.target.checked) { if (asking === 'share') confirm(undefined); else share(false) } else confirm('share') }} />
    </label>}
    {asking === 'share' && <div className="ink-confirm">
      <p>成员会用你的账号查看{writes ? '和改动' : ''}数据。</p>
      <button type="button" className="ink-accent" autoFocus onClick={() => share(true)}>打开</button>
      <button type="button" onClick={() => confirm(undefined)}>取消</button>
    </div>}

    {adding && secrets(pasteAccount, '连接')}
    {another.waiting && <div className="ink-waiting" role="status">
      <p>在打开的页面上点同意。</p>
      <a href={another.waiting.url} target="_blank" rel="noreferrer noopener">打开授权页</a>
      <button type="button" onClick={another.cancel}>取消</button>
    </div>}
    {failed && <p role="alert">{failed}</p>}

    <div className="ink-page-foot">
      <button type="button" className="ink-quiet" disabled={!!busy} onClick={() => void act('refresh', () => api('services/' + service.id + '/refresh', 'POST', {}))}><Busy on={busy === 'refresh'}>更新清单</Busy></button>
      {!service.expired && service.sign === 'approve' && <button type="button" className="ink-quiet" disabled={!!busy} onClick={signIn}>重新授权</button>}
      {service.sign !== 'none' && <button type="button" className="ink-quiet" disabled={!!busy} aria-expanded={service.sign === 'paste' ? adding : undefined} onClick={addAccount}>再连一个账号</button>}
      {/* The second press of the same button does it, so no window has to ask. */}
      <button type="button" className={asking === 'disconnect' ? 'ink-sure' : 'ink-quiet ink-danger'} disabled={!!busy}
        onBlur={() => confirm(now => now === 'disconnect' ? undefined : now)}
        onClick={() => { if (asking !== 'disconnect') confirm('disconnect'); else { confirm(undefined); void act('disconnect', () => api('services/' + service.id, 'DELETE')) } }}>
        {asking === 'disconnect' ? '确定断开' : '断开'}
      </button>
    </div>
  </div>
}
