import { useCallback, useEffect, useState } from 'react'
import type { Role } from '../../../src/platform'
import { tint } from '../../native/mark'
import { roleName, workspaceApi as api, type RunTask, type Space, type WorkspaceInfo } from '../../workspace-api'
import { Link } from './Link'

type Member = { id: string; name: string; role: Role }
type Invitation = { id: string; role?: Role; expires: number }
type Given = Exclude<Role, 'owner'>
const given = ['edit', 'comment', 'read'] as const
const Roles = ({ label, value, busy, change }: { label: string; value: Role; busy: boolean; change: (role: Given) => void }) =>
  <select aria-label={label} value={value} disabled={busy} onChange={event => change(event.target.value as Given)}>{given.map(role => <option key={role} value={role}>{roleName[role]}</option>)}</select>

export function People({ info, space, run, busy }: { info: WorkspaceInfo; space: Space; run: RunTask; busy: boolean }) {
  const [members, list] = useState<Member[]>([])
  const [waiting, hold] = useState<Invitation[]>([])
  const [role, choose] = useState<Given>('edit')
  const [link, show] = useState('')
  const [sure, ask] = useState('')
  const owner = space.role === 'owner', base = 'workspaces/' + space.id + '/'
  const load = useCallback(async () => {
    list((await api<{ members: Member[] }>(base + 'members')).members)
    if (owner) hold((await api<{ invitations: Invitation[] }>(base + 'invitations')).invitations)
  }, [base, owner])
  // Reading again only follows the space. `run` is new on every render.
  useEffect(() => { show(''); run(load) }, [load])
  const remove = (path: string, id: string) => {
    if (sure !== id) return ask(id)
    run(async () => { await api(base + path + '/' + id, 'DELETE'); ask(''); if (path === 'invitations') show(''); await load() })
  }
  const drop = (path: string, id: string, word: string, name: string) => <button type="button" className="if-quiet" data-sure={sure === id || undefined} disabled={busy} aria-label={(sure === id ? '确认' : '') + word + ' ' + name}
    onClick={() => remove(path, id)} onBlur={() => ask('')}>{sure === id ? '确认' + word : word}</button>
  return <div className="is-part" role="group" aria-label="成员">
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
    </>}
    <ul>{members.map(member => <li key={member.id}>
      <b aria-hidden="true" style={{ background: tint(member.name) }}>{Array.from(member.name)[0]}</b>
      <span>{member.name}{member.id === info.user.id && <small>你</small>}</span>
      {owner && member.role !== 'owner' ? <>
        {drop('members', member.id, '移除', member.name)}
        <Roles label={member.name + '的权限'} value={member.role} busy={busy} change={next => run(async () => { await api(base + 'members/' + member.id, 'PATCH', { role: next }); await load() })} />
      </> : <em>{roleName[member.role]}</em>}
    </li>)}</ul>
    {waiting.length > 0 && <><h3>还没用的邀请</h3><ul>{waiting.map(item => <li key={item.id}>
      <span>{roleName[item.role ?? 'read']}<small>{new Date(item.expires * 1000).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 失效</small></span>
      {drop('invitations', item.id, '撤销', '邀请')}
    </li>)}</ul></>}
  </div>
}
