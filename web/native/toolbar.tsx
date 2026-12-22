import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import type { Awareness } from 'y-protocols/awareness'
import type { Doc } from 'yjs'
import { BookOpen as Book, CloudCheck, CloudOff, FileText as File, PenTool as Board, Redo2 as Redo, RefreshCw as CloudSync, Undo2 as Undo } from 'lucide-react'
import { agentLogo } from './logos'
import type { Project } from '../../src/domain'
import type { Connection } from './session'
import type { Point } from './geometry'

export type NativeActions = {
  actions?: ReactNode
  onAnnotate?: (anchor: string, quote: string) => void
  /** Show the work to an audience, one slide at a time. */
  presenting?: boolean
  /** Discussion beside the text. The document decides where the column sits. */
  margin?: ReactNode
}

export type Workspace = NativeActions & {
  doc: Doc
  project: Project
  readOnly: boolean
  awareness?: Awareness
  room?: { id: string; key: string }
  publishedId?: string
  connection?: Connection
  pending: boolean
}

type ToolProps = {
  icon: ComponentType<{ size?: number; strokeWidth?: number }>
  label: string
  shortcut?: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children?: ReactNode
}

export function Tool({ icon: Icon, label, shortcut, active, disabled, onClick, children }: ToolProps) {
  return <button type="button" title={shortcut ? label + ' · ' + shortcut : label}
    className="ink-tool" aria-label={label} aria-pressed={active} disabled={disabled}
    onMouseDown={event => event.preventDefault()} onClick={onClick}>
    <Icon size={18} strokeWidth={1.75} />{children}
  </button>
}

export function HistoryTools({ undo, redo }: { undo?: () => void; redo?: () => void }) {
  return <>
    <Tool label="撤销" icon={Undo} shortcut="⌘ / Ctrl Z" disabled={!undo} onClick={() => undo?.()} />
    <Tool label="重做" icon={Redo} shortcut="⌘ / Ctrl ⇧ Z" disabled={!redo} onClick={() => redo?.()} />
  </>
}

const colors = ['#c23b22', '#2f6db3', '#2c7d59', '#7a55b0', '#b5651d', '#0f7f8a', '#b03a74', '#5c7a1f']
const names = ['松鼠', '海燕', '知更鸟', '白鲸', '梅花鹿', '山雀', '蜂鸟', '雨燕']

export function identity(id: number, nickname?: string) {
  let name = nickname
  try { name ??= localStorage.getItem('inkflow.author') ?? '' } catch { /* Private browsing */ }
  return { id, name: name?.trim().slice(0, 32) || names[id % names.length] + ' ' + (id % 90 + 10), color: colors[id % colors.length] }
}

/** An agent without a known logo gets two letters, because several share an initial. */
export function AgentMark({ name }: { name: string }) {
  const logo = agentLogo(name)
  return logo ? <img src={logo} alt="" draggable={false} /> : <>{[...name.replace(/\s/g, '')].slice(0, 2).join('')}</>
}

type Peer = { id: number; name: string; color: string; pointer?: Point; agent: boolean; doing?: string }
const activity: Record<string, string> = { read: '正在看', edit: '正在改', comment: '正在看评论' }

export function usePeers(awareness?: Awareness, includePointer = false) {
  const [peers, setPeers] = useState<Peer[]>([])
  useEffect(() => {
    if (!awareness) return
    const refresh = () => {
      const people: Peer[] = []
      awareness.getStates().forEach(({ user, pointer }, id) => {
        if (id === awareness.clientID || !user || typeof user.name !== 'string') return
        people.push({
          id,
          name: user.name.slice(0, 20),
          agent: user.agent === true, doing: activity[user.doing],
          color: /^#[a-f0-9]{6}$/i.test(user.color) ? user.color : identity(id).color,
          pointer: includePointer && Number.isFinite(pointer?.x) && Number.isFinite(pointer?.y) ? pointer : undefined,
        })
      })
      setPeers(old => !includePointer && people.length === old.length &&
        people.every((p, i) => old[i].id === p.id && old[i].name === p.name && old[i].color === p.color && old[i].doing === p.doing) ? old : people)
    }
    refresh()
    awareness.on('change', refresh)
    return () => awareness.off('change', refresh)
  }, [awareness, includePointer])
  return peers
}

export function TopBar({ workspace, children, menu, onPeer }: {
  workspace: Workspace
  children?: ReactNode
  menu?: ReactNode
  /** Show where a peer is working. */
  onPeer?: (id: number) => void
}) {
  const { project, awareness, connection, pending, readOnly, actions } = workspace
  const present = usePeers(awareness), peers = present.filter(p => !p.agent), agents = present.filter(p => p.agent)
  if (readOnly && workspace.publishedId) return <header className="ink-top ink-public">
    <details className="ink-read-status"
      onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.open = false }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false }}>
      <summary><Book size={15} />公开阅读</summary>
      <p>想一起改原稿，请让作者点「邀请协作」，发给你可编辑的链接。复制后，你和同伴改的是另一份。</p>
    </details>
    {actions}
  </header>
  if (readOnly && !actions) return null
  const Icon = project.kind === 'board' ? Board : File
  const online = connection === 'online'
  const Status = online ? (pending ? CloudSync : CloudCheck) : connection === 'connecting' ? CloudSync : CloudOff
  const status = online ? pending ? '保存中' : '已保存' : connection === 'connecting' ? '连接中' : '未同步'
  return <header className={'ink-top' + (readOnly ? ' ink-viewing' : '')}>
    <div className="ink-name"><Icon size={17} strokeWidth={1.75} /><span>{project.title}</span></div>
    {!readOnly && children && <div className="ink-tools" role="toolbar" aria-label={project.kind === 'board' ? '白板工具' : '文档工具'}>{children}</div>}
    <div className="ink-presence">
      {peers.length > 0 && <span className="ink-peers" title={peers.map(p => p.name).join('、')}
        role="group" aria-label={`共 ${peers.length + 1} 人编辑`}>
        {peers.slice(0, 3).map(p => onPeer
          ? <button type="button" key={p.id} style={{ backgroundColor: p.color }} onClick={() => onPeer(p.id)}
            title={'查看 ' + p.name + ' 的位置'} aria-label={'查看 ' + p.name + ' 的位置'}>{p.name[0]}</button>
          : <span key={p.id} style={{ backgroundColor: p.color }}>{p.name[0]}</span>)}
        {peers.length > 3 && <span>+{peers.length - 3}</span>}
        {peers.length > 1 && <small>{peers.length + 1} 人</small>}
      </span>}
      {agents.length > 0 && <span className="ink-peers ink-agents" role="group" aria-label={agents.map(p => p.name + (p.doing ?? '')).join('、')}>
        {agents.slice(0, 3).map(p => {
          const label = p.name + (p.doing ?? '')
          return onPeer ? <button type="button" key={p.id} style={{ backgroundColor: p.color }} onClick={() => onPeer(p.id)} title={label} aria-label={label}><AgentMark name={p.name} /></button>
            : <span key={p.id} style={{ backgroundColor: p.color }} title={label}><AgentMark name={p.name} /></span>
        })}
      </span>}
      {connection && !readOnly && <span className="ink-connection" title={status}>
        <Status size={15} strokeWidth={1.75} />
        <span>{status}</span>
      </span>}
      {menu}
      {actions}
    </div>
  </header>
}
