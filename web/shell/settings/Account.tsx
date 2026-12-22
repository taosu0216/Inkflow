import { useState } from 'react'
import { tint } from '../../native/mark'
import { workspaceApi as api, type RunTask, type WorkspaceInfo } from '../../workspace-api'
import { Link } from './Link'

export function Account({ info, run, busy, refresh }: { info: WorkspaceInfo; run: RunTask; busy: boolean; refresh: () => Promise<unknown> }) {
  const [name, rename] = useState(info.user.name)
  const [link, show] = useState('')
  const save = () => {
    const next = name.trim()
    if (!next) return rename(info.user.name)
    if (next !== info.user.name) run(async () => { await api('session', 'PATCH', { name: next }); await refresh(); window.dispatchEvent(new Event('inkflow:space')) })
  }
  return <div className="is-part" role="group" aria-label="我的账户">
    <div className="is-who">
      <b aria-hidden="true" style={{ background: tint(info.user.name) }}>{Array.from(info.user.name)[0]}</b>
      <label>昵称<input value={name} maxLength={60} onChange={event => rename(event.target.value)} onBlur={save}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }} /></label>
    </div>
    <div className="is-item">
      <span>在另一台设备登录<small>链接 10 分钟内可用一次，只发给自己</small></span>
      <button type="button" className="if-secondary" disabled={busy} onClick={() => run(async () => {
        const { code } = await api<{ code: string }>('session/transfer', 'POST', {})
        show(location.origin + '/#transfer=' + code)
      })}>生成链接</button>
    </div>
    {link && <Link key={link} label="个人登录链接" url={link} secret />}
  </div>
}
