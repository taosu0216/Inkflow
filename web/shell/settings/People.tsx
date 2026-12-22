import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { Role } from '../../../src/platform'
import { useWays } from '../../login/open'
import { tint } from '../../native/mark'
import { roleName, workspaceApi as api, type RunTask, type Space, type WorkspaceInfo } from '../../workspace-api'
import { Link } from './Link'

type Member = { id: string; name: string; role: Role; temporary?: boolean | number }
type Invitation = { id: string; role?: Role; expires: number; email?: string }
type Received = { id: string; space: string; inviter: string; role: Role }
type Given = Exclude<Role, 'owner'>
const given = ['edit', 'comment', 'read'] as const
/** `owner` offers handing the space over as one more choice of the same list. */
const Roles = ({ label, value, busy, change, owner }: { label: string; value: Role; busy: boolean; change: (role: Given) => void; owner?: () => void }) =>
  <select aria-label={label} value={value} disabled={busy} onChange={event => event.target.value === 'owner' ? owner?.() : change(event.target.value as Given)}>
    {given.map(role => <option key={role} value={role}>{roleName[role]}</option>)}{owner && <option value="owner">转让给对方…</option>}</select>

export function People({ info, space, run, busy }: { info: WorkspaceInfo; space: Space; run: RunTask; busy: boolean }) {
  const [members, list] = useState<Member[]>([])
  const [waiting, hold] = useState<Invitation[]>([])
  const [role, choose] = useState<Given>('edit')
  const [link, show] = useState('')
  const [sure, ask] = useState('')
  const [email, type] = useState('')
  const [sent, note] = useState('')
  const [mailed, post] = useState<Invitation[]>([])
  const [received, receive] = useState<Received[]>([])
  const [heir, name] = useState<Member>()
  const ways = useWays()
  const owner = space.role === 'owner', base = 'workspaces/' + space.id + '/'
  const load = useCallback(async () => {
    list((await api<{ members: Member[] }>(base + 'members')).members)
    if (owner) {
      hold((await api<{ invitations: Invitation[] }>(base + 'invitations')).invitations)
      post((await api<{ invitations: Invitation[] }>(base + 'emails')).invitations)
    }
    receive((await api<{ invitations: Received[] }>('invitations')).invitations)
  }, [base, owner])
  // Reading again only follows the space. `run` is new on every render.
  useEffect(() => { show(''); note(''); name(undefined); run(load) }, [load])
  const invite = (to: string, as: Role) => run(async () => {
    note('')
    const result = await api<{ local?: boolean }>(base + 'emails', 'POST', { email: to, role: as }).finally(load)
    type('')
    note(result.local ? '本机模式：邮件内容在服务日志里' : '已发给 ' + to)
  })
  const remove = (path: string, id: string) => {
    if (sure !== id) return ask(id)
    run(async () => {
      await api(base + path + '/' + id, 'DELETE')
      // What is open may belong to the space just left.
      if (id === info.user.id) return location.assign('/new?open=workspace')
      ask('')
      if (path === 'invitations') show('')
      await load()
    })
  }
  const drop = (path: string, id: string, word: string, name: string) => <button type="button" className="if-quiet" data-sure={sure === id || undefined} disabled={busy} aria-label={(sure === id ? '确认' : '') + word + ' ' + name}
    onClick={() => remove(path, id)} onBlur={() => ask('')}>{sure === id ? '确认' + word : word}</button>
  const pending = [...mailed, ...waiting]
  return <div className="is-part" role="group" aria-label="成员">
    {received.map(item => <div className="is-item" key={item.id}>
      <span>{item.inviter} 邀请你加入「{item.space}」<small>{roleName[item.role]}</small></span>
      <button type="button" className="if-primary" disabled={busy} onClick={() => run(async () => { await api('invitations/' + item.id, 'POST', {}); location.assign('/new?open=workspace') })}>接受</button>
    </div>)}
    {owner && <>
      <div className="is-item">
        <span>邀请加入「{space.name}」<small>能打开这个空间的全部作品</small></span>
        <Roles label="邀请权限" value={role} busy={busy} change={next => { choose(next); show('') }} />
        <button type="button" className="if-secondary" disabled={busy} onClick={() => run(async () => {
          const { code } = await api<{ code: string }>(base + 'invitations', 'POST', { role })
          show(location.origin + '/#join=' + code)
          await load()
        })}>生成链接</button>
      </div>
      {link && <Link key={link} label={'邀请链接，' + roleName[role] + '，24 小时内可用一次'} url={link} />}
      {ways?.email && info.user.email && <form className="is-link" onSubmit={(event: FormEvent) => { event.preventDefault(); invite(email, role) }}>
        <input className="if-input" type="email" required maxLength={254} aria-label="受邀人的邮箱" placeholder="或填邮箱发邀请" value={email} onChange={event => type(event.target.value)} />
        <button className="if-secondary" disabled={busy}>发送</button>
      </form>}
      {sent && <p role="status">{sent}</p>}
    </>}
    <ul>{members.map(member => <li key={member.id}>
      <b aria-hidden="true" style={{ background: tint(member.name) }}>{Array.from(member.name)[0]}</b>
      <span>{member.name}{member.id === info.user.id ? <small>你</small> : !!member.temporary && <small>临时账户</small>}</span>
      {owner && member.role !== 'owner' ? <>
        {drop('members', member.id, '移除', member.name)}
        <Roles label={member.name + '的权限'} value={member.role} busy={busy} owner={() => name(member)}
          change={next => run(async () => { await api(base + 'members/' + member.id, 'PATCH', { role: next }); await load() })} />
      </> : <em>{roleName[member.role]}</em>}
    </li>)}</ul>
    {heir && <div className="is-item">
      <span>把空间转让给 {heir.name}<small>你变为可编辑</small></span>
      <button type="button" className="if-quiet" onClick={() => name(undefined)}>取消</button>
      <button type="button" className="if-secondary is-danger" disabled={busy} onClick={() => run(async () => {
        await api(base + 'owner', 'POST', { person: heir.id })
        location.assign('/new?open=workspace')
      })}>确认转让</button>
    </div>}
    {pending.length > 0 && <><h3>还没用的邀请</h3><ul>{pending.map(item => <li key={item.id}>
      <span>{item.email ?? roleName[item.role ?? 'read']}<small>{item.email && roleName[item.role ?? 'read'] + ' · '}{new Date(item.expires * 1000).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 失效</small></span>
      {item.email && ways?.email && <button type="button" className="if-quiet" disabled={busy} aria-label={'重发给 ' + item.email} onClick={() => invite(item.email!, item.role!)}>重发</button>}
      {drop(item.email ? 'emails' : 'invitations', item.id, '撤销', item.email ?? '邀请')}
    </li>)}</ul></>}
    {/* The only owner hands the space over before leaving it. */}
    {(!owner || members.filter(member => member.role === 'owner').length > 1) && <div className="is-item">
      <span>离开「{space.name}」</span>
      {drop('members', info.user.id, '离开', space.name)}
    </div>}
  </div>
}
