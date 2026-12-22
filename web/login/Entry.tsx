import { useEffect, useState } from 'react'
import { workspaceApi, type WorkspaceInfo } from '../workspace-api'
import { openAccount, useWays } from './open'
import './login.css'

/** One quiet line for a temporary account where there is no sidebar to carry the mark. */
export function BindHint({ next }: { next?: string }) {
  const ways = useWays()
  if (!ways?.any) return null
  return <button type="button" className="ink-hint" onClick={() => openAccount({ view: 'login', next })}>未绑定邮箱 · <b>绑定</b></button>
}

/** The corner of the start page. A bound account needs nothing here. */
export function StartAccount() {
  const ways = useWays()
  const [info, set] = useState<WorkspaceInfo | null>()
  // Reading the session creates no account. A visitor is answered with a refusal.
  useEffect(() => { void workspaceApi<WorkspaceInfo>('session').then(set, () => set(null)) }, [])
  if (!ways?.any || info === undefined || info && !info.user.temporary) return null
  return <button type="button" className="if-quiet ink-corner" onClick={() => openAccount({ view: 'login' })}>{info ? '绑定邮箱' : '登录'}</button>
}
