import { useEffect, useState, type ReactNode } from 'react'
import type { Awareness } from 'y-protocols/awareness'
import type { Doc } from 'yjs'
import Board from 'kubai-icons-react/icons/whiteboard'
import File from 'kubai-icons-react/icons/file-text'
import CloudCheck from 'kubai-icons-react/icons/cloud-check'
import CloudSync from 'kubai-icons-react/icons/cloud-sync'
import CloudOff from 'kubai-icons-react/icons/cloud-off'
import Undo from 'kubai-icons-react/line/icons/undo'
import Redo from 'kubai-icons-react/line/icons/redo'
import type { Project } from '../../src/domain'
import type { Connection } from './session'
import type { Point } from './geometry'

export type Workspace = {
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
  icon: typeof Undo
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
    <Icon trigger="parent" size={19} />{children}
  </button>
}

export function HistoryTools({ undo, redo }: { undo?: () => void; redo?: () => void }) {
  return <>
    <Tool label="撤销" icon={Undo} shortcut="⌘ / Ctrl Z" disabled={!undo} onClick={() => undo?.()} />
    <Tool label="重做" icon={Redo} shortcut="⌘ / Ctrl ⇧ Z" disabled={!redo} onClick={() => redo?.()} />
  </>
}

const colors = ['#19836d', '#bc582a', '#426dc7', '#8060be', '#b94176', '#397989', '#84642f', '#628637']
const names = ['松鼠', '海燕', '知更鸟', '白鲸', '梅花鹿', '山雀', '蜂鸟', '雨燕']

export function identity(id: number, nickname?: string) {
  let name = nickname
  try { name ??= localStorage.getItem('inkflow.author') ?? '' } catch { /* Private browsing */ }
  return { name: name?.trim().slice(0, 32) || names[id % names.length] + ' ' + (id % 90 + 10), color: colors[id % colors.length] }
}

type Peer = { id: number; name: string; color: string; pointer?: Point }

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
          color: /^#[a-f0-9]{6}$/i.test(user.color) ? user.color : identity(id).color,
          pointer: includePointer && Number.isFinite(pointer?.x) && Number.isFinite(pointer?.y) ? pointer : undefined,
        })
      })
      setPeers(old => !includePointer && people.length === old.length &&
        people.every((p, i) => old[i].id === p.id && old[i].name === p.name && old[i].color === p.color) ? old : people)
    }
    refresh()
    awareness.on('change', refresh)
    return () => awareness.off('change', refresh)
  }, [awareness, includePointer])
  return peers
}

export function TopBar({ workspace, children }: { workspace: Workspace; children?: ReactNode }) {
  const { project, awareness, connection, pending, readOnly } = workspace
  const peers = usePeers(awareness)
  if (readOnly) return null
  const Icon = project.kind === 'board' ? Board : File
  const online = connection === 'online'
  const Status = online ? (pending ? CloudSync : CloudCheck) : connection === 'connecting' ? CloudSync : CloudOff
  const status = online ? pending ? '保存中' : '已保存' : connection === 'connecting' ? '连接中' : '未同步'
  return <header className="ink-top">
    <div className="ink-name"><Icon size={20} color="#156255" /><span>{project.title}</span></div>
    <div className="ink-tools" role="toolbar" aria-label={project.kind === 'board' ? '白板工具' : '文档工具'}>{children}</div>
    <div className="ink-presence">
      {peers.length > 0 && <span className="ink-peers" title={peers.map(p => p.name).join('、')}>
        {peers.slice(0, 3).map(p => <span key={p.id} style={{ backgroundColor: p.color }}>{p.name[0]}</span>)}
        {peers.length > 3 && <span>+{peers.length - 3}</span>}
      </span>}
      {connection && <span className="ink-connection" title={status}>
        <Status size={17} color={online ? '#498175' : 'currentColor'} />
        <span>{status}</span>
      </span>}
    </div>
  </header>
}
