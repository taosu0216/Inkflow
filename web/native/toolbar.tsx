import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import type { Awareness } from 'y-protocols/awareness'
import type { Doc } from 'yjs'
import { CloudCheck, CloudOff, FileText as File, PenTool as Board, Redo2 as Redo, RefreshCw as CloudSync, Undo2 as Undo } from 'lucide-react'
import { agentLogo } from './logos'
import type { Project } from '../../src/domain'
import type { RoomComment } from '../../src/room/types'
import { Title } from '../shell/Title'
import { Presence } from './presence'
import { publishSeats, type Doing, type Seat } from './seats'
import type { Connection } from './session'
import type { Point } from './geometry'

export type NativeActions = {
  actions?: ReactNode
  /** Opens the sidebar where it does not fit beside the work. */
  menu?: ReactNode
  onAnnotate?: (anchor: string, quote: string) => void
  /** Show the work to an audience, one slide at a time. */
  presenting?: boolean
  /** Discussion beside the text. The document decides where the column sits. */
  margin?: ReactNode
  /** Open comment threads, for the marks a board keeps on their places. */
  threads?: RoomComment[]
  onThread?: (id: string) => void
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
  icon: ComponentType<{ size?: number; strokeWidth?: number; trigger?: 'parent' }>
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
    {/* An icon that listens for focus itself becomes a second tab stop. */}
    <Icon size={18} strokeWidth={1.75} trigger="parent" />{children}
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

type Peer = Seat & { pointer?: Point }
const activities: Doing[] = ['type', 'drag', 'edit', 'read', 'comment']

export function usePeers(awareness?: Awareness, includePointer = false) {
  const [peers, setPeers] = useState<Peer[]>([])
  useEffect(() => {
    if (!awareness) return
    const refresh = () => {
      const people: Peer[] = []
      awareness.getStates().forEach(({ user, pointer, doing }, id) => {
        if (id === awareness.clientID || !user || typeof user.name !== 'string') return
        people.push({
          id,
          name: user.name.slice(0, 20),
          agent: user.agent === true, doing: activities.find(name => name === (user.agent === true ? user.doing : doing)),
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

/** Saving takes a moment after every key. Only a wait long enough to wonder about is worth showing. */
function useLasting(now: boolean, wait = 2000) {
  const [lasting, show] = useState(false)
  useEffect(() => {
    if (!now) return show(false)
    const timer = setTimeout(() => show(true), wait)
    return () => clearTimeout(timer)
  }, [now, wait])
  return now && lasting
}

/** A reader came for the work. What else can be done stands quietly at its top, leaves as they read on, and is back when they turn back. */
function PublicBar({ children }: { children: ReactNode }) {
  const [place, stand] = useState<'top' | 'over' | 'away'>('top')
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    const page = bar.current?.parentElement?.querySelector('.ink-page')
    if (!page) return
    // Counted from where the reader last turned, so a trembling finger changes nothing.
    let turned = page.scrollTop, last = turned, down = true, tall = page.scrollHeight
    const move = () => {
      const now = Math.max(0, Math.min(page.scrollTop, page.scrollHeight - page.clientHeight))
      // A file that opens above changes the height, and the browser moves the page to match. The reader did not.
      if (page.scrollHeight !== tall) { tall = page.scrollHeight; turned = now }
      else if (now !== last && now > last !== down) { down = now > last; turned = last }
      last = now
      if (now <= 16) stand('top')
      else if (Math.abs(now - turned) < 12) return
      // Someone at the button with the keyboard keeps it.
      else stand(down && !bar.current?.querySelector(':focus-visible') ? 'away' : 'over')
    }
    if (turned > 16) stand('away')
    page.addEventListener('scroll', move, { passive: true })
    return () => page.removeEventListener('scroll', move)
  }, [])
  return <header ref={bar} className="ink-top ink-public" data-place={place} inert={place === 'away'}>{children}</header>
}

export function TopBar({ workspace, children, menu, onPeer, following }: {
  workspace: Workspace
  children?: ReactNode
  menu?: ReactNode
  /** Show where a peer is working. */
  onPeer?: (id: number) => void
  following?: number
}) {
  const { project, awareness, connection, readOnly, actions } = workspace, pending = useLasting(workspace.pending)
  const seats = usePeers(awareness)
  useEffect(() => { publishSeats(seats) }, [seats])
  useEffect(() => () => publishSeats([]), [])
  if (readOnly && workspace.publishedId) return <PublicBar>{actions}</PublicBar>
  if (readOnly && !actions) return null
  const Icon = project.kind === 'board' ? Board : File
  const online = connection === 'online'
  const Status = online ? (pending ? CloudSync : CloudCheck) : connection === 'connecting' ? CloudSync : CloudOff
  const status = online ? pending ? '保存中' : '已保存' : connection === 'connecting' ? '连接中' : '未同步'
  return <header className={'ink-top' + (readOnly ? ' ink-viewing' : '')}>
    <div className="ink-name">{workspace.menu}<Icon size={17} strokeWidth={1.75} /><Title title={project.title} /></div>
    {!readOnly && children && <div className="ink-tools" role="toolbar" aria-label={project.kind === 'board' ? '白板工具' : '文档工具'}>{children}</div>}
    <div className="ink-presence">
      <Presence seats={seats} onPick={onPeer} following={following} />
      {connection && !readOnly && <span className="ink-connection" title={status} data-saved={status === '已保存' || undefined}>
        <Status size={15} strokeWidth={1.75} />
        <span>{status}</span>
      </span>}
      {menu}
      {actions}
    </div>
  </header>
}
