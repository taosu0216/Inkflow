import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CircleUserRound, Users, X } from 'lucide-react'
import { workspaceApi as api, type RunTask, type WorkspaceInfo } from '../workspace-api'
import { destinationFor } from './api'
import { Account } from './settings/Account'
import { People } from './settings/People'
import './settings.css'

const parts = { account: ['我的账户', CircleUserRound], people: ['成员', Users] } as const
export type SettingsPart = keyof typeof parts

/** The person and the space. What belongs to one work stays with that work. */
export default function Settings({ part: first, roomId, close }: { part: SettingsPart; roomId?: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [part, turn] = useState(first)
  const [info, know] = useState<WorkspaceInfo>()
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const run: RunTask = task => {
    wait(true)
    report('')
    task().catch(error => report(error instanceof Error ? error.message : '没有成功，请重试。')).finally(() => wait(false))
  }
  const refresh = async () => know(await api<WorkspaceInfo>('session', 'POST', {}))
  // Signing in has a window of its own. Two on top of each other say nothing more.
  useEffect(() => { addEventListener('inkflow:account', close); return () => removeEventListener('inkflow:account', close) }, [close])
  // Closed while still on the page, so the keyboard goes back to where it came from.
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => run(refresh), [])
  const at = info && destinationFor(roomId, info), space = info?.workspaces.find(item => item.projects.some(project => project.id === at))
  return <dialog ref={dialog} className="if-ui is-settings" aria-label="设置" onCancel={event => { event.preventDefault(); close() }} onPointerDown={event => { if (event.target === dialog.current) close() }}>
    <div>
      <nav>{(Object.keys(parts) as SettingsPart[]).map(id => { const [name, Icon] = parts[id]; return <button type="button" key={id} aria-current={id === part ? 'page' : undefined} onClick={() => { report(''); turn(id) }}><Icon size={17} strokeWidth={1.75} />{name}</button> })}</nav>
      <main aria-busy={busy}>
        <header><h2>{parts[part][0]}</h2><button type="button" className="if-icon" aria-label="关闭设置" onClick={close}><X size={18} strokeWidth={1.75} /></button></header>
        {error && <p role="alert">{error}</p>}
        {info && space && (part === 'account' ? <Account {...{ info, run, busy, refresh }} /> : <People {...{ info, space, run, busy }} />)}
      </main>
    </div>
  </dialog>
}
