import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import Arrow from 'kubai-icons-react/line/icons/arrow-up-right'
import Save from 'kubai-icons-react/line/icons/save'
import Download from 'kubai-icons-react/line/icons/download'
import Reset from 'kubai-icons-react/line/icons/rotate-ccw'
import Phone from 'kubai-icons-react/line/icons/smartphone'
import Desktop from 'kubai-icons-react/line/icons/monitor'
import Close from 'kubai-icons-react/line/icons/x'
import Pencil from 'kubai-icons-react/line/icons/pencil'
import { Code2, History, Menu, MessageSquare, Presentation, Settings2, Share2, UserPlus } from 'lucide-react'
import type { StudioProps } from './session'
import type { Project } from '../src/domain'
import { ReviewContext, useReview } from './review'
import { ReviewBar } from './shell/ReviewBar'
import { Surface } from './shell/Surface'
import { kindIcons } from './shell/kinds'
import { Mentions, Sidebar, useSidebar, type Row } from './shell/Sidebar'
import { Sheet } from './shell/Sheet'
import { Presence } from './native/presence'
import { tint } from './native/mark'
import { downloadProject } from './shell/api'
import { Members, Publish, Share } from './shell/Publication'

const NewWork = lazy(() => import('./shell/NewWork'))
const Margin = lazy(() => import('./shell/Margin'))
const Comments = lazy(() => import('./shell/Comments'))
const Versions = lazy(() => import('./shell/Versions'))
const Source = lazy(() => import('./shell/Source'))
const WorkspacePanel = lazy(() => import('./WorkspacePanel'))

const panels = {
  comments: '评论', versions: '版本', members: '成员', share: '分享', create: '新建作品', workspace: '空间与项目', people: '空间成员',
  connections: '连接器', agents: '连接 AI 助手', mentions: '提到我的', settings: '作品设置', publish: '发布作品', reload: '读取最新版本',
}
type Panel = keyof typeof panels
const spacePanels = { workspace: 'works', people: 'people', connections: 'connections', agents: 'agents' } as const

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
  const { room, draft, dirty, busy, pending, connected, error, conflict, revision, access, commentsTick } = session
  const [panel, setPanel] = useState<Panel | undefined>(() => !session.room && new URLSearchParams(location.search).get('open') === 'workspace' ? 'workspace' : undefined)
  const [selection, setSelection] = useState<{anchor: string; quote: string}>()
  const [editing, edit] = useState(false)
  const [phone, togglePhone] = useState(false)
  const [presenting, present] = useState(false)
  const [refresh, refreshPreview] = useState(0)
  const [preview, render] = useState(draft)
  const [seen, markSeen] = useState(0)
  const [picking, pick] = useState(false)
  const side = useSidebar()
  const [span, measureSpan] = useState(() => innerWidth)
  const wide = span - side.width >= 1120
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
    const measure = () => measureSpan(innerWidth)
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
      case 'create': return <NewWork session={session} />
      case 'workspace': case 'people': case 'connections': case 'agents':
        return <WorkspacePanel key={panel} tab={spacePanels[panel]} room={editable ? room : undefined} project={draft} change={session.change} close={close} />
      case 'mentions': return <Mentions room={room?.id} />
      case 'members': return <Members session={session} manage={() => open('people')} />
      case 'share': return <Share session={session} />
      case 'publish': return editable && <Publish session={session} />
      case 'comments': return <Comments session={session} picking={picking} pick={pick} selection={selection} />
      case 'versions': return editable && <Versions session={session} close={close} />
      case 'settings': return <div className="if-stack">
        {editable && <Rename session={session} close={close} />}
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
  const press = (name: Panel) => () => panel === name ? close() : open(name)
  const collaboration = room && !presenting && <>
    <button className="is-talk" type="button" title="查看评论" aria-label="查看评论" aria-description={unread ? '有新评论' : undefined} disabled={picking} aria-expanded={panel === 'comments'} onClick={press('comments')}>
      <MessageSquare size={17} strokeWidth={1.75} />{unread && <i />}</button>
    <button className="is-share is-line" type="button" title={permissions} aria-label={permissions} disabled={picking} aria-expanded={panel === 'members'} onClick={press('members')}>
      <UserPlus size={15} strokeWidth={2} /><span>{permissions}</span></button>
    {editable && <button className="is-share is-solid" type="button" disabled={picking || blocked} aria-expanded={panel === 'publish'} onClick={press('publish')}>{session.publishedUrl ? '更新发布' : '发布'}</button>}
  </>
  const menu = side.narrow && !presenting && <button type="button" className="if-open" aria-label="展开 inkFlow 菜单" aria-expanded={side.open} onClick={() => side.toggle(true)}>
    <Menu size={19} strokeWidth={1.75} />{(error || conflict || dirty) && <i />}</button>
  // Talking, inviting and publishing stay in the top right corner. This list holds the rest.
  const rows: Row[] = [
    // Until there is a public link, publishing in the corner is the only thing to do about it.
    ...session.publishedUrl ? [{ id: 'share', label: '分享', icon: Share2, run: press('share') }] : [],
    ...editable ? [{ id: 'versions', label: '版本', icon: History, note: room ? '第 ' + revision + ' 版' : undefined, run: press('versions') }] : [],
    { id: 'present', label: '演示', icon: Presentation, disabled: pending, run: startPresentation },
    ...sourceAvailable ? [{ id: 'source', label: editing ? '关闭源码' : '编辑源码', icon: Code2, run: () => { edit(!editing); close() } }] : [],
    { id: 'settings', label: '设置', icon: Settings2, run: press('settings') },
  ]
  // The draft name is in the list and in the bar. A page's own bar would repeat it over the page.
  const Kind = kindIcons[draft.kind]
  const seats = session.names.filter(name => name !== session.author).map((name, id) => ({ id, name, color: tint(name), agent: false }))
  return <ReviewContext.Provider value={review.context}><div className="if-stage" style={{ '--side': (presenting ? 0 : side.width) + 'px' } as CSSProperties}>
    {!presenting && <Sidebar side={side} room={room} title={draft.title} kind={draft.kind} status={status} rows={rows} active={panel} open={open} create={() => open('create')} known={session.known} />}
    {editing && sourceAvailable && <div className="if-ui if-source-slot">
      <Suspense fallback={<p role="status">正在打开源码…</p>}><Source session={session} close={() => edit(false)} /></Suspense>
    </div>}
    {/* The drawer covers the work, so the keyboard stays in the drawer. */}
    <div className="if-main" inert={side.narrow && side.open}>
    {!native && !presenting && <header className="if-ui if-top">
      {menu}<strong><Kind size={17} strokeWidth={1.75} /><span>{draft.title}</span></strong>
      <Presence seats={seats} />
      <small role="status">{status}</small>
      {editable && (!room || dirty || error) && <button className="is-share is-line" type="button" onClick={() => void session.save()} disabled={blocked}><span>{room ? '保存草稿' : '保存到我的空间'}</span></button>}
      {collaboration}
    </header>}
    <main className={'if-surface' + (phone && !native && !presenting ? ' is-phone' : '')}>
      <Surface key={refresh} draftRef={nativeDraft}
        project={native || draft.kind !== preview.kind ? draft : preview} room={room} readOnly={readOnly} localPreview={!editable}
        margin={beside && <Suspense fallback={null}>
          {/* The space stays when the cards hide, so the text never moves sideways under the pointer. */}
          {panel !== 'comments' && !picking && <Margin session={session} selection={selection} clear={() => setSelection(undefined)} />}</Suspense>}
        actions={native && collaboration} menu={menu} presenting={presenting} onAnnotate={native && room && !presenting && !picking && access !== 'read' ? annotate : undefined}
        onChange={session.change} onReload={session.reload} onPending={session.onPending} onSnapshot={session.onSnapshot} />
    </main></div>
    <div className="if-ui">
      {presenting ? <button className="if-exit" title="退出演示" aria-label="退出演示" onClick={exitPresentation}>
        <Close trigger="auto" size={17} />
      </button> : <>
        {panel && <Sheet title={panels[panel]} right={panel === 'comments' || panel === 'members' || panel === 'publish'} hidden={picking} close={close}>
          <Suspense fallback={<p role="status">正在打开…</p>}>{content()}</Suspense>
        </Sheet>}
        {!picking && <ReviewBar review={review} />}
        {session.visit && !conflict && !error && <div className="if-visit" role="status"><i aria-hidden="true" />{session.visit}</div>}
        {(conflict || error) && panel !== 'reload' && <div className="if-alert" role="alert">
          {conflict ? <>其他人保存了新版本。<button className="if-secondary" onClick={() => open('reload')}>读取最新版本</button></> : error}
        </div>}
      </>}
    </div>
  </div></ReviewContext.Provider>
}
