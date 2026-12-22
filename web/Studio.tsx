import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import Message from 'kubai-icons-react/icons/message-circle'
import History from 'kubai-icons-react/icons/history'
import MembersIcon from 'kubai-icons-react/icons/user-group'
import ShareIcon from 'kubai-icons-react/icons/share'
import Folder from 'kubai-icons-react/icons/folder-open'
import Code from 'kubai-icons-react/icons/code'
import Present from 'kubai-icons-react/icons/presentation'
import Settings from 'kubai-icons-react/icons/settings'
import Plus from 'kubai-icons-react/line/icons/plus'
import Chevron from 'kubai-icons-react/line/icons/chevron-right'
import Arrow from 'kubai-icons-react/line/icons/arrow-up-right'
import Save from 'kubai-icons-react/line/icons/save'
import Download from 'kubai-icons-react/line/icons/download'
import Reset from 'kubai-icons-react/line/icons/rotate-ccw'
import Phone from 'kubai-icons-react/line/icons/smartphone'
import Desktop from 'kubai-icons-react/line/icons/monitor'
import Close from 'kubai-icons-react/line/icons/x'
import Pencil from 'kubai-icons-react/line/icons/pencil'
import { MessageSquare, UserPlus } from 'lucide-react'
import type { StudioProps } from './session'
import type { Project } from '../src/domain'
import { ReviewContext, useReview } from './review'
import { ReviewBar } from './shell/ReviewBar'
import { Surface } from './shell/Surface'
import Dock from './shell/Dock'
import { downloadProject } from './shell/api'
import { Members, Publish, Share } from './shell/Publication'

const NewWork = lazy(() => import('./shell/NewWork'))
const Margin = lazy(() => import('./shell/Margin'))
const Comments = lazy(() => import('./shell/Comments'))
const Versions = lazy(() => import('./shell/Versions'))
const Source = lazy(() => import('./shell/Source'))
const WorkspacePanel = lazy(() => import('./WorkspacePanel'))

const panels = {
  menu: 'inkFlow', comments: '评论', versions: '版本', members: '成员', share: '分享',
  create: '新建作品', workspace: '空间与项目', settings: '作品设置', publish: '发布作品', reload: '读取最新版本',
}
type Panel = keyof typeof panels

const shortcuts = [
  ['comments', Message, 'currentColor'], ['versions', History, 'currentColor'],
  ['members', MembersIcon, 'currentColor'], ['share', ShareIcon, 'currentColor'],
] as const

function Rename({ session, close }: { session: StudioProps; close: () => void }) {
  const [original] = useState(session.draft.title)
  const [name, setName] = useState(session.draft.title)
  const renamed = original !== session.draft.title
  return <form className="if-stack" onSubmit={async e => {
    e.preventDefault()
    if (renamed || !name.trim() || session.busy) return
    session.change({ ...session.draft, title: name.trim() })
    if (session.room) await session.save()
    close()
  }}>
    <label className="if-label">作品名称
      <input className="if-input" aria-label="作品名称" maxLength={120} value={name}
        onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} />
    </label>
    {renamed && !session.dirty && <p role="alert">作品名称已改为「{session.draft.title}」。请重新打开设置，核对名称。</p>}
    <button className="if-secondary" disabled={renamed || session.busy || session.pending || session.conflict || !name.trim() || name.trim() === session.draft.title}>
      <Pencil trigger="auto" size={16} />修改名称
    </button>
  </form>
}

export default function Studio(session: StudioProps) {
  const { room, draft, dirty, busy, pending, connected, error, conflict, revision, access, peers, commentsTick } = session
  const [panel, setPanel] = useState<Panel | undefined>(() => !session.room && new URLSearchParams(location.search).get('open') === 'workspace' ? 'workspace' : undefined)
  const [selection, setSelection] = useState<{anchor: string; quote: string}>()
  const [editing, edit] = useState(false)
  const [phone, togglePhone] = useState(false)
  const [presenting, present] = useState(false)
  const [refresh, refreshPreview] = useState(0)
  const [preview, render] = useState(draft)
  const [seen, markSeen] = useState(0)
  const [picking, pick] = useState(false)
  const [wide, widen] = useState(() => innerWidth >= 1180)
  const editable = access === 'edit'
  const review = useReview(session, presenting)
  const native = draft.kind === 'document' || draft.kind === 'board'
  const nativeDraft = useRef<(() => Project) | null>(null)
  const download = () => downloadProject(nativeDraft.current?.() ?? draft)
  const sourceAvailable = editable && !native && draft.kind !== 'bundle'
  const blocked = busy || conflict || pending
  const unread = commentsTick > seen
  // Beside the text there is room for a discussion. Elsewhere it opens in the panel.
  const beside = draft.kind === 'document' && !!room && wide && !presenting
  const status = conflict ? '有新版本' : busy || pending ? '保存中…' : dirty ? '有未保存的更改'
    : !room ? '本地草稿' : access === 'read' ? '仅查看' : access === 'comment' ? '可评论' : '已保存'

  // Keep running previews alive while typing and while opening review panels.
  useEffect(() => {
    if (native) return
    if (!editing) { render(draft); return }
    const timer = setTimeout(() => render(draft), 320)
    return () => clearTimeout(timer)
  }, [draft, editing, native])

  useEffect(() => {
    if (panel === 'comments' || beside) markSeen(commentsTick)
  }, [panel, commentsTick, beside])

  useEffect(() => {
    const measure = () => widen(innerWidth >= 1180)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  function open(next?: Panel) {
    if (next !== 'comments') setSelection(undefined)
    setPanel(next)
  }

  function annotate(anchor: string, quote: string) {
    if (!room || access === 'read' || presenting || picking) return
    setSelection({ anchor, quote })
    if (!beside || panel === 'comments') open('comments')
  }

  function close() {
    open(undefined)
    pick(false)
  }

  function startPresentation() {
    close()
    edit(false)
    present(true)
    void document.documentElement.requestFullscreen?.().catch(() => {})
  }
  function exitPresentation() {
    present(false)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }

  useEffect(() => {
    if (!presenting) return
    window.addEventListener('inkflow:exit-presentation', exitPresentation)
    return () => window.removeEventListener('inkflow:exit-presentation', exitPresentation)
  }, [presenting])

  useEffect(() => {
    const changed = () => { if (!document.fullscreenElement) present(false) }
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && editable) {
        event.preventDefault()
        if (!blocked && !panel) void session.save()
      }
      if (event.key === 'Escape') {
        if (picking) pick(false)
        else if (presenting) exitPresentation()
        else if (panel) close()
        else if (editing) edit(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [blocked, panel, session.save, editing, picking, presenting, editable])

  function content() {
    switch (panel) {
      case 'menu': return <div className="if-menu">
        <div className="if-summary">
          <button className="if-name" title={editable ? '修改作品名称' : draft.title}
            disabled={!editable} onClick={() => open('settings')}>
            <span>{draft.title}</span>{editable && <Pencil trigger="auto" size={15} />}
          </button>
          <div className="if-inline">
            <small>{status}</small>
            {room && <small>版本 {revision}</small>}
            {room && <button className="if-online" onClick={() => open('members')}>
              <i data-online={connected} />{connected ? peers + ' 人在线' : '连接中…'}
            </button>}
          </div>
        </div>
        <div className="if-shortcuts">
          {shortcuts.map(([name, Icon, color]) => name === 'versions' && !editable ? null :
            <button key={name} onClick={() => open(name)}>
              <Icon trigger="auto" color={color} size={27} />
              {panels[name]}{name === 'comments' && unread && <i className="if-badge" />}
            </button>)}
        </div>
        <div className="if-group">
          <button className="if-row" onClick={() => open('workspace')}>
            <Folder trigger="auto" color="currentColor" size={21} /><span>空间与项目</span><Chevron trigger="auto" size={15} />
          </button>
          {sourceAvailable && <button className="if-row" onClick={() => { edit(!editing); close() }}>
            <Code trigger="auto" color="currentColor" size={21} /><span>{editing ? '关闭源码' : '编辑源码'}</span>
          </button>}
          <button className="if-row" disabled={pending} onClick={startPresentation}>
            <Present trigger="auto" color="currentColor" size={21} /><span>演示</span>
          </button>
          <button className="if-row" onClick={() => open('settings')}>
            <Settings trigger="auto" color="currentColor" size={21} /><span>设置</span><Chevron trigger="auto" size={15} />
          </button>
        </div>
        {editable && (!room || dirty || error) && <button className="if-secondary" onClick={() => void session.save()} disabled={blocked}>
          <Save trigger="auto" size={17} />{room ? '保存草稿' : '保存到我的空间'}
        </button>}
        <div className="if-actions">
          <button className="if-secondary" onClick={() => open('create')}><Plus trigger="auto" size={16} />新建作品</button>
          {editable && <button className="if-primary" onClick={() => open('publish')} disabled={blocked}>
            {session.publishedUrl ? '更新发布' : '发布'}<Arrow trigger="auto" size={17} />
          </button>}
        </div>
      </div>
      case 'create': return <NewWork session={session} />
      case 'workspace': return <WorkspacePanel room={editable ? room : undefined} project={draft} change={session.change} close={close} />
      case 'members': return <Members session={session} />
      case 'share': return <Share session={session} publish={() => open('publish')} members={() => open('members')} />
      case 'publish': return editable && <Publish session={session} done={() => open('share')} />
      case 'comments': return <Comments session={session} picking={picking} pick={pick} selection={selection} />
      case 'versions': return editable && <Versions session={session} close={close} />
      case 'settings': return <div className="if-stack">
        {editable && <Rename session={session} close={() => open('menu')} />}
        {!native && <div className="if-group">
          <button className="if-row" onClick={() => { togglePhone(!phone); close() }}>
            {phone ? <Desktop trigger="auto" size={18} /> : <Phone trigger="auto" size={18} />}
            <span>{phone ? '恢复全宽' : '预览手机尺寸'}</span>
          </button>
          <button className="if-row" onClick={() => { refreshPreview(n => n + 1); close() }}>
            <Reset trigger="auto" size={18} /><span>重新载入预览</span>
          </button>
        </div>}
        {editable && draft.kind !== 'bundle' && <button className="if-secondary" onClick={download}>
          <Download trigger="auto" size={17} />下载草稿
        </button>}
      </div>
      case 'reload': return <div className="if-stack">
        <p>读取新版本会替换未保存的更改。可以下载当前草稿留作副本。</p>
        <button className="if-secondary" onClick={download}><Download trigger="auto" size={17} />下载当前草稿</button>
        <button className="if-primary" onClick={() => { session.reload(); close() }}>放弃更改并读取</button>
      </div>
    }
  }

  const readOnly = !editable || presenting
  const permissions = session.canInvite ? '邀请协作' : editable ? '可编辑' : access === 'comment' ? '可评论' : '仅查看'
  const collaboration = native && room && !presenting && <>
    <button className="ink-discuss" type="button" title="查看评论" aria-label="查看评论" disabled={picking}
      aria-expanded={panel === 'comments'} onClick={() => panel === 'comments' ? close() : open('comments')}>
      <MessageSquare size={17} strokeWidth={1.75} />{unread && <i />}
    </button>
    <button className="ink-collaborate" type="button" title={permissions} aria-label={permissions} disabled={picking}
      aria-expanded={panel === 'members'} onClick={() => panel === 'members' ? close() : open('members')}>
      <UserPlus size={15} strokeWidth={2} /><span>{permissions}</span>
    </button>
  </>
  return <ReviewContext.Provider value={review.context}><div className="if-stage">
    {editing && sourceAvailable && <div className="if-ui if-source-slot">
      <Suspense fallback={<p role="status">正在打开源码…</p>}><Source session={session} close={() => edit(false)} /></Suspense>
    </div>}
    <main className={'if-surface' + (phone && !native && !presenting ? ' is-phone' : '')}>
      <Surface key={refresh} draftRef={nativeDraft}
        project={native || draft.kind !== preview.kind ? draft : preview} room={room} readOnly={readOnly} localPreview={!editable}
        margin={beside && <Suspense fallback={null}>
          {/* The space stays when the cards hide, so the text never moves sideways under the pointer. */}
          {panel !== 'comments' && !picking && <Margin session={session} selection={selection} clear={() => setSelection(undefined)} />}</Suspense>}
        actions={collaboration} presenting={presenting} onAnnotate={native && room && !presenting && !picking && access !== 'read' ? annotate : undefined}
        onChange={session.change} onReload={session.reload} onPending={session.onPending} onSnapshot={session.onSnapshot} />
    </main>
    <div className="if-ui">
      {presenting ? <button className="if-exit" title="退出演示" aria-label="退出演示" onClick={exitPresentation}>
        <Close trigger="auto" size={17} />
      </button> : <>
        <Dock title={panel && panels[panel]} hidden={picking} close={close} warning={!!error || conflict || dirty || pending}
          unread={unread} create={() => open('create')} toggle={() => panel ? close() : open('menu')}
          back={panel !== 'menu' ? () => open('menu') : undefined}>
          <Suspense fallback={<p role="status">正在打开…</p>}>{content()}</Suspense>
        </Dock>
        {!picking && <ReviewBar review={review} />}
        {session.visit && !conflict && !error && <div className="if-visit" role="status"><i aria-hidden="true" />{session.visit}</div>}
        {(conflict || error) && panel !== 'reload' && <div className="if-alert" role="alert">
          {conflict ? <>其他人保存了新版本。<button className="if-secondary" onClick={() => open('reload')}>读取最新版本</button></> : error}
        </div>}
      </>}
    </div>
  </div></ReviewContext.Provider>
}
