import { useEffect, useState, type FormEvent } from 'react'
import { goToGoogle, openAccount, useWays } from '../../login/open'
import { tint } from '../../native/mark'
import { workspaceApi as api, type RunTask, type WorkspaceInfo } from '../../workspace-api'
import { Link } from './Link'

type Props = { info: WorkspaceInfo; run: RunTask; busy: boolean; refresh: () => Promise<unknown> }
type Device = { id: string; name: string; used: string; current: boolean }
type Space = { id: string; name: string; works: number }
type Erasure = { proof: 'code' | 'fresh' | 'confirm'; remove: Space[]; blocked: Space[]; leave: Space[] }

const day = (value: string) => new Date(value).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
const named = (spaces: Space[]) => spaces.map(space => '「' + space.name + '」' + (space.works ? space.works + ' 件作品' : '')).join('、')
const digits = (value: string) => value.replace(/\D/g, '').slice(0, 6)
const submit = (action: () => void) => (event: FormEvent) => { event.preventDefault(); action() }

function Code({ label, value, set }: { label: string; value: string; set: (code: string) => void }) {
  return <input aria-label={label} placeholder={label} inputMode="numeric" autoComplete="one-time-code" required autoFocus pattern="[0-9]{6}" value={value} onChange={event => set(digits(event.target.value))} />
}

/** A code to the current address, then one to the new address. */
function ChangeEmail({ run, busy, done, close }: { run: RunTask; busy: boolean; done: () => void; close: () => void }) {
  const [step, turn] = useState<'current' | 'new'>('current')
  const [email, type] = useState('')
  const [code, enter] = useState('')
  return <form className="is-fields" aria-label="更换邮箱" onSubmit={submit(() => run(async () => {
    await api('login/change/' + (step === 'current' ? 'new' : 'confirm'), 'POST', { email, code })
    enter('')
    if (step === 'current') return turn('new')
    done()
  }))}>
    <Code key={step} label={step === 'current' ? '现邮箱收到的验证码' : '新邮箱收到的验证码'} value={code} set={enter} />
    {step === 'current' && <input type="email" aria-label="新邮箱" placeholder="新邮箱" required autoComplete="email" maxLength={254} value={email} onChange={event => type(event.target.value)} />}
    <button className="if-primary" disabled={busy || code.length !== 6}>{step === 'current' ? '下一步' : '更换'}</button>
    <button type="button" className="if-quiet" onClick={close}>取消</button>
  </form>
}

/** What goes, what stands in the way and how to confirm, before anything is removed. */
function Erase({ run, busy }: { run: RunTask; busy: boolean }) {
  const [plan, show] = useState<Erasure>()
  const [code, enter] = useState('')
  const [sent, mark] = useState(false)
  const [sure, agree] = useState(false)
  const blocked = !!plan?.blocked.length
  return <>
    <div className="is-item">
      <span>注销账户{plan && <small>无法恢复</small>}</span>
      <button type="button" className="if-quiet" disabled={busy} onClick={() => plan ? show(undefined) : run(async () => show(await api<Erasure>('login/erase')))}>{plan ? '取消' : '注销…'}</button>
    </div>
    {plan && <div className="is-erase">
      {plan.remove.length > 0 && <p>删除：{named(plan.remove)}，连同公开页面和文件</p>}
      {plan.leave.length > 0 && <p>退出：{named(plan.leave)}，你添加的连接器会删除</p>}
      {blocked ? <p role="alert">{named(plan.blocked)} 还有其他成员，请先在「成员」里转让</p>
        : plan.proof === 'fresh' ? <p>请先退出并重新登录，10 分钟内回来注销</p>
          : <div className="is-fields">
            {plan.proof === 'code' && (sent ? <Code label="邮件里的验证码" value={code} set={enter} />
              : <button type="button" className="if-secondary" disabled={busy} onClick={() => run(async () => { await api('login/erase/code', 'POST', {}); mark(true) })}>发送验证码</button>)}
            {plan.proof === 'confirm' && <label><input type="checkbox" checked={sure} onChange={event => agree(event.target.checked)} />删除这个临时账户</label>}
            <button type="button" className="if-secondary is-danger" disabled={busy || plan.proof === 'code' && code.length !== 6 || plan.proof === 'confirm' && !sure}
              onClick={() => run(async () => { await api('login/erase', 'POST', { code, confirm: sure }); location.assign('/') })}>确认注销</button>
          </div>}
    </div>}
  </>
}

export function Account({ info, run, busy, refresh }: Props) {
  const ways = useWays()
  const [name, rename] = useState(info.user.name)
  const [link, show] = useState('')
  const [account, know] = useState<{ google: boolean; agents: number }>()
  const [devices, list] = useState<Device[]>([])
  const [changing, change] = useState(false)
  const [leaving, ask] = useState(false)
  const email = info.user.email
  const load = async () => {
    const [own, listed] = await Promise.all([api<{ google: boolean; agents: number }>('login/account'), api<{ devices: Device[] }>('login/devices')])
    know(own)
    list(listed.devices)
  }
  useEffect(() => run(load), [email])
  const save = () => {
    const next = name.trim()
    if (!next) return rename(info.user.name)
    if (next !== info.user.name) run(async () => { await api('session', 'PATCH', { name: next }); await refresh(); window.dispatchEvent(new Event('inkflow:space')) })
  }
  const leave = () => run(async () => { await api('session', 'DELETE'); location.assign('/') })
  return <div className="is-part" role="group" aria-label="我的账户">
    <div className="is-who">
      <b aria-hidden="true" style={{ background: tint(info.user.name) }}>{Array.from(info.user.name)[0]}</b>
      <label>昵称<input value={name} maxLength={60} onChange={event => rename(event.target.value)} onBlur={save}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }} /></label>
    </div>
    {(email || ways?.any) && <div className="is-item">
      <span>邮箱<small>{email ?? '未绑定，换设备会找不回'}</small></span>
      {!email ? <button type="button" className="if-primary" onClick={() => openAccount({ view: 'login' })}>绑定邮箱</button>
        : ways?.email && !changing && <button type="button" className="if-secondary" disabled={busy} onClick={() => run(async () => { await api('login/change/start', 'POST', {}); change(true) })}>更换</button>}
    </div>}
    {changing && <ChangeEmail run={run} busy={busy} close={() => change(false)} done={() => { change(false); run(async () => { await refresh(); await load() }) }} />}
    {email && account && (account.google || ways?.google) && <div className="is-item">
      <span>Google<small>{account.google ? '已绑定' : '未绑定'}</small></span>
      {account.google ? ways?.email && <button type="button" className="if-secondary" disabled={busy} onClick={() => run(async () => { await api('login/google', 'DELETE'); await load() })}>解绑</button>
        : <button type="button" className="if-secondary" disabled={busy} onClick={() => run(() => goToGoogle({ intent: 'link', next: location.pathname === '/new' ? '/new?open=workspace' : location.pathname }))}>绑定</button>}
    </div>}
    {/* An account that can sign in by itself needs no link. */}
    {(!email || ways && !ways.any) && <>
      <div className="is-item">
        <span>在另一台设备登录<small>链接 10 分钟内可用一次，只发给自己</small></span>
        <button type="button" className="if-secondary" disabled={busy} onClick={() => run(async () => {
          const { code } = await api<{ code: string }>('session/transfer', 'POST', {})
          show(location.origin + '/#transfer=' + code)
        })}>生成链接</button>
      </div>
      {link && <Link key={link} label="个人登录链接" url={link} secret />}
    </>}
    {devices.length > 0 && <>
      <div className="is-item">
        <span>登录中的设备{!!account?.agents && <small>另有 {account.agents} 个 AI 助手凭证</small>}</span>
        {devices.length > 1 && <button type="button" className="if-secondary" disabled={busy} onClick={() => run(async () => { await api('login/devices', 'DELETE'); await load() })}>退出其他设备</button>}
      </div>
      <ul className="is-devices">{devices.map(device => <li key={device.id}>
        <span>{device.name}<small>{day(device.used)}</small></span>
        {device.current ? <em>这台</em> : <button type="button" className="if-quiet" disabled={busy} aria-label={'让 ' + device.name + ' 退出'}
          onClick={() => run(async () => { await api('login/devices/' + device.id, 'DELETE'); await load() })}>退出</button>}
      </li>)}</ul>
    </>}
    <div className="is-item">
      <span>退出登录{leaving && <small>没绑定邮箱，退出后找不回</small>}</span>
      <button type="button" className={'if-secondary' + (leaving ? ' is-danger' : '')} disabled={busy} onBlur={() => ask(false)}
        onClick={() => email || leaving ? leave() : ask(true)}>{leaving ? '仍然退出' : '退出'}</button>
    </div>
    <Erase run={run} busy={busy} />
  </div>
}
