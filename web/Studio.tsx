import { lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Download from 'kubai-icons-react/line/icons/download'
import Close from 'kubai-icons-react/line/icons/x'
import { Send, ChevronDown, Code2, Copy, Download as Save, Globe, History, Link, Menu, MessageSquare, Monitor, Presentation, RotateCcw, Smartphone, UserPlus, PencilLine } from 'lucide-react'
import { client, type StudioProps } from './session'
import type { Project } from '../src/domain'
import { ReviewContext, useReview } from './review'
import { ReviewPanel, sentIn, unsentIn } from './shell/ReviewPanel'
import { RenameContext, Title } from './shell/Title'
import { Surface } from './shell/Surface'
import { kindIcons } from './shell/kinds'
import type { Action, Row } from './shell/Sidebar'
import { report, SideContext } from './shell/face'
import { go } from './shell/router'
import { Sheet } from './shell/Sheet'
import { keepLook, Rows } from './shell/Wait'
import { lookOf } from '../src/waiting'
import { WordsBar } from './shell/WordsBar'
import { Picker } from './shell/Picker'
import { Popover } from './shell/Popover'
import { Presence } from './native/presence'
import { tint } from './native/mark'
import { destinationFor, downloadProject, messageFor, rememberDestination } from './shell/api'
import { workspaceApi, type WorkspaceInfo } from './workspace-api'
import type { SettingsPart } from './shell/Settings'
import { Members, Publish } from './shell/Publication'
import { useThreads } from './shell/discussion'
import { createLink, InspectContext } from './edit/link'
import { useShared } from './edit/shared'

const NewWork = lazy(() => import('./shell/NewWork'))
const Margin = lazy(() => import('./shell/Margin'))
const Beside = lazy(() => import('./shell/Beside'))
const Comments = lazy(() => import('./shell/Comments'))
const Versions = lazy(() => import('./shell/Versions'))
const Source = lazy(() => import('./shell/Source'))
const DirectEdit = lazy(() => import('./edit/Editor'))
const Settings = lazy(() => import('./shell/Settings'))

const panels = {
  review: '提交给助手',
  comments: '评论', versions: '版本', members: '成员', create: '从模板或文件',
  publish: '发布作品', reload: '读取最新版本',
}
type Panel = keyof typeof panels
const spaceWide = new Set<Panel>(['create', 'reload'])

export default function Studio(session: StudioProps) {
  const { room, draft, dirty, busy, pending, connected, error, conflict, access, commentsTick } = session
  const [panel, setPanel] = useState<Panel>()
  const [since, setSince] = useState<{ from: number; by: string }>()
  const [settings, arrange] = useState<SettingsPart>()
  const [selection, setSelection] = useState<{ anchor: string; quote: string; label?: string }>()
  // Pointing at the work to say what a comment is about.
  const [pointing, point] = useState(false)
  const [more, showMore] = useState(false)
  const arrow = useRef<HTMLButtonElement>(null)
  const [editing, edit] = useState(false)
  // Changing a web page by pointing at it. What was tried stays while the work is open, in or out of the mode.
  const [page] = useState(createLink)
  const [directing, direct] = useState(false)
  const [directed, setDirected] = useState(false)
  const [trying, count] = useState(0)
  const [bar, setBar] = useState<HTMLSpanElement | null>(null)
  const [phone, togglePhone] = useState(false)
  const [presenting, present] = useState(false)
  const [refresh, refreshPreview] = useState(0)
  const [preview, render] = useState(draft)
  const [seen, markSeen] = useState(0)
  const written = useRef('')
  const side = useContext(SideContext)
  const [span, measureSpan] = useState(() => innerWidth)
  const wide = span - side.width >= 1120
  const editable = access === 'edit'
  const review = useReview(session, presenting)
  const threads = useThreads(session, (draft.kind === 'board' || pointing) && !presenting)
  // A new object each time, so pressing the same mark again opens its thread again.
  const [focus, setFocus] = useState<{ id: string }>()
  const native = draft.kind === 'document' || draft.kind === 'board'
  const nativeDraft = useRef<(() => Project) | null>(null)
  const download = () => downloadProject(nativeDraft.current?.() ?? draft)
  const sourceAvailable = editable && !native && draft.kind !== 'bundle'
  const blocked = busy || conflict || pending
  const directable = editable && (draft.kind === 'html' || draft.kind === 'react' || draft.kind === 'bundle')
  const shared = useShared(room, directable, session.feedbackTick, session.author)
  // Once here the editor stays: it is what takes a trial off the page when the last one goes.
  if (!directed && directable && shared.entries.size) setDirected(true)
  // Changing a page hands the named trials over as a round of their own.
  const hand = room && (async (edits: string[], all: boolean) => {
    try {
      await client.submitFeedback(room, { edits, author: session.author, ...all && { all } })
      return true
    } catch (error) {
      session.fail(messageFor(error))
      return false
    }
  })
  const unread = commentsTick > seen
  // Beside the text there is room for a discussion. Elsewhere it opens in the panel.
  const beside = draft.kind === 'document' && !!room && wide && !presenting
  // On a wide screen the invite button already names a limited permission. On a phone it is only an icon.
  const limited = access === 'read' ? '仅查看' : access === 'comment' ? '可评论' : undefined
  // The list says what lasts. Saving comes and goes with every key.
  const standing = conflict ? '有新版本' : !room ? '本地草稿' : side.narrow ? limited : undefined
  const status = conflict ? '有新版本' : busy || pending ? '保存中…' : dirty ? '有未保存的更改'
    : !room ? '本地草稿' : limited ? (side.narrow ? limited : '') : '已保存'

  // What has to wait for the text to be saved starts by itself a moment later.
  const latest = useRef(session), waiting = useRef<(() => void) | undefined>(undefined), saving = busy || pending
  latest.current = session
  const settled = (work: () => void) => { if (saving) waiting.current = work; else work() }
  useEffect(() => {
    if (saving) return
    const work = waiting.current
    waiting.current = undefined
    work?.()
  }, [saving])

  // Keep running previews alive while typing and while opening review panels.
  useEffect(() => {
    if (native) return
    if (!editing) { render(draft); return }
    const timer = setTimeout(() => render(draft), 320)
    return () => clearTimeout(timer)
  }, [draft, editing, native])

  useEffect(() => {
    if (panel === 'comments' || beside || pointing) markSeen(commentsTick)
  }, [panel, commentsTick, beside, pointing])

  useEffect(() => {
    const measure = () => measureSpan(innerWidth)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  const open = (next?: Panel) => { setSince(undefined); setPanel(next); if (next) point(false) }
  const [unselect] = useState(() => () => setSelection(undefined))

  const talkable = !!room && access !== 'read' && !presenting
  function startPointing() {
    if (!talkable) return open('comments')
    close()
    direct(false)
    point(true)
  }

  function annotate(anchor: string, quote: string, label?: string) {
    if (!talkable) return
    setSelection({ anchor, quote, label })
    // It is written beside its words, which the panel would cover.
    setPanel(undefined)
  }

  function close() {
    setFocus(undefined)
    open(undefined)
  }

  function startPresentation() {
    close()
    point(false)
    edit(false)
    direct(false)
    present(true)
    void document.documentElement.requestFullscreen?.().catch(() => {})
  }
  function exitPresentation() {
    present(false)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }

  // Escape pressed inside a web page arrives this way.
  const leavePointing = () => { if (selection) setSelection(undefined); else point(false) }
  useEffect(() => {
    if (!presenting && !pointing) return
    const leave = presenting ? exitPresentation : leavePointing
    window.addEventListener('inkflow:exit-presentation', leave)
    return () => window.removeEventListener('inkflow:exit-presentation', leave)
  }, [presenting, pointing, selection])

  useEffect(() => {
    const changed = () => { if (!document.fullscreenElement) present(false) }
    document.addEventListener('fullscreenchange', changed)
    // Going back to another work while presenting leaves full screen behind.
    return () => { document.removeEventListener('fullscreenchange', changed); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) }
  }, [])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      // Keys in a panel in the middle of the page are that panel's own.
      if (event.defaultPrevented || event.isComposing || settings || (event.target as Element).closest?.('dialog[data-center]')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && editable) {
        event.preventDefault()
        if (!blocked && !panel) void session.save()
      }
      if (event.key === 'Escape') {
        if (presenting) exitPresentation()
        else if (panel) close()
        else if (pointing) leavePointing()
        else if (editing) edit(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [blocked, panel, settings, session.save, editing, presenting, editable, pointing, selection])

  async function duplicate() {
    try {
      const project = destinationFor(room!.id, await workspaceApi<WorkspaceInfo>('session'))
      const { id } = await workspaceApi<{ id: string }>('rooms/' + room!.id + '/clone?project=' + project, 'POST', {})
      rememberDestination(id, project)
      go('/room/' + id)
    } catch (error) { session.fail(messageFor(error)) }
  }

  function content() {
    switch (panel) {
      case 'create': return <NewWork session={session} close={close} />
      case 'members': return <Members session={session} manage={() => { close(); arrange('people') }} />
      case 'review': return <ReviewPanel review={review} />
      case 'publish': return editable && <Publish session={session} />
      case 'comments': return <Comments session={session} focus={focus} />
      case 'versions': return editable && <Versions key={since?.from} since={since} session={session} close={close} />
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
  // A round of page changes is followed and taken back in their own list, so it needs no second button here.
  const unsent = unsentIn(review), last = sentIn(review), sent = last?.edits ? undefined : last
  const publishing = !session.publishedUrl ? '发布' : session.unpublished ? '更新发布' : '已发布'
  const collaboration = room && !presenting && <>
    {(unsent > 0 || sent || panel === 'review') && <button className="is-share is-line is-hand" type="button" title={unsent ? '提交给助手' : '已提交，等助手读取'} aria-label={unsent ? '提交给助手，' + unsent + ' 项' : '已提交，等助手读取'} aria-expanded={panel === 'review'} onClick={press('review')}>
      <Send size={14} strokeWidth={2} /><span>{unsent ? '提交给助手' : '已提交'}</span>{unsent > 0 && <b>{unsent}</b>}</button>}
    {talkable ? <span className="is-split">
      <button className="is-talk" type="button" title={pointing ? '结束评论 · Esc' : '写评论'} aria-label={pointing ? '结束评论' : '写评论'} aria-pressed={pointing} onClick={() => pointing ? point(false) : startPointing()}>
        <MessageSquare size={17} strokeWidth={1.75} fill={pointing ? 'currentColor' : 'none'} /></button>
      <button ref={arrow} className="is-talk is-more" type="button" title="更多评论选项" aria-label="更多评论选项" aria-description={unread ? '有新评论' : undefined} aria-haspopup="menu" aria-expanded={more} onClick={() => showMore(!more)}>
        <ChevronDown size={13} strokeWidth={2} />{unread && <i />}</button>
      {more && <Popover anchor={arrow} close={() => showMore(false)} label="评论">
        <button type="button" role="menuitem" onClick={() => { showMore(false); open('comments') }}><span>显示所有评论</span></button></Popover>}
    </span> : <button className="is-talk" type="button" title="查看评论" aria-label="查看评论" aria-description={unread ? '有新评论' : undefined} aria-expanded={panel === 'comments'} onClick={press('comments')}>
      <MessageSquare size={17} strokeWidth={1.75} />{unread && <i />}</button>}
    <button className="is-share is-line" type="button" title={permissions} aria-label={permissions} aria-expanded={panel === 'members'} onClick={press('members')}>
      <UserPlus size={15} strokeWidth={2} /><span>{permissions}</span></button>
    {/* With nothing new to send, the button reads as a state and stops calling for a press. */}
    {editable && <button className={'is-share ' + (trying || session.publishedUrl && !session.unpublished ? 'is-line' : 'is-solid')} type="button" aria-expanded={panel === 'publish'} onClick={press('publish')}>
      {publishing}</button>}
  </>
  const menu = side.narrow && !presenting && <button type="button" className="if-open" aria-label="展开 inkFlow 菜单" aria-expanded={side.open} onClick={() => side.toggle(true)}>
    <Menu size={19} strokeWidth={1.75} />{(error || conflict || dirty) && <i />}</button>
  // Talking, inviting, publishing and the public link stay in the top right corner. This list holds the rest.
  const rows: Row[] = [
    ...editable ? [{ id: 'versions', label: '版本', icon: History, run: press('versions') }] : [],
    { id: 'present', label: '演示', icon: Presentation, run: () => settled(startPresentation) },
    // Changing a web page where it stands ends where it began. With the list tucked away, the bar above the page ends it.
    ...directable && !(side.narrow && directing) ? [{ id: 'direct', label: directing ? '结束编辑' : '编辑', icon: PencilLine, run: () => { edit(false); point(false); direct(!directing); setDirected(true); close() } }] : [],
    ...sourceAvailable ? [{ id: 'source', label: editing ? '关闭源码' : '编辑源码', icon: Code2, run: () => { direct(false); edit(!editing); close() } }] : [],
  ]
  const copyLink = (url: string) => navigator.clipboard.writeText(url).catch(() => {
    session.fail('没能复制，请手动复制：' + url)
    throw Error()
  })
  const link: Action[] = session.publishedUrl ? [{ label: '复制公开链接', icon: Link, done: '链接已复制', run: () => copyLink(session.publishedUrl!) }] : []
  // The buttons over the work, for the command panel, under the names they have there.
  const commands: Action[] = room && !presenting ? [
    ...talkable ? [{ label: '评论', icon: MessageSquare, run: startPointing }] : [],
    { label: '显示所有评论', icon: MessageSquare, run: () => open('comments') },
    ...session.canInvite ? [{ label: '邀请协作', icon: UserPlus, run: () => open('members') }] : [],
    ...editable ? [{ label: publishing, icon: Globe, run: () => open('publish') }] : [],
    ...link,
  ] : []
  // Seldom needed, so they wait behind the dots beside the name.
  const actions: Action[] = [
    ...!native ? [{ label: phone ? '恢复全宽' : '预览手机尺寸', icon: phone ? Monitor : Smartphone, run: () => togglePhone(!phone) },
      { label: '重新载入预览', icon: RotateCcw, run: () => refreshPreview(n => n + 1) }] : [],
    ...room && !room.key && editable ? [{ label: '复制一份', icon: Copy, run: () => void duplicate() }] : [],
    ...editable && draft.kind !== 'bundle' ? [{ label: '下载草稿', icon: Save, run: download }] : [],
    // People who can publish find the link in that panel.
    ...!editable ? link : [],
  ]
  const rename = editable && !conflict ? (title: string) => settled(() => { const now = latest.current; now.change({ ...now.draft, title }); if (now.room) void now.save() }) : undefined
  // The draft name is in the list and in the bar. A page's own bar would repeat it over the page.
  const Kind = kindIcons[draft.kind]
  const seats = session.names.filter(name => name !== session.author).map((name, id) => ({ id, name, color: tint(name), agent: false }))
  // A document keeps its own, with its theme.
  useEffect(() => { if (room && draft.kind !== 'document') keepLook(room.id, lookOf(draft.kind)) }, [room?.id, draft.kind])
  // The list beside the work shows these. It stays while works come and go.
  useLayoutEffect(() => report({ room, title: draft.title, kind: draft.kind, status: standing, rows, actions, commands, rename, active: panel ?? (directing ? 'direct' : editing ? 'source' : undefined), presenting, published: !!session.publishedUrl,
    work: { room: editable ? room : undefined, project: draft, change: session.change },
    create: () => open('create'), settings: () => { close(); arrange('account') }, known: session.known }))
  return <ReviewContext.Provider value={review.context}><RenameContext.Provider value={rename}>
    {editing && sourceAvailable && <div className="if-ui if-source-slot">
      <Suspense fallback={<Rows label="正在打开源码" shape="lines" count={8} style={{ padding: 20, boxSizing: 'border-box' }} />}><Source session={session} close={() => edit(false)} /></Suspense>
    </div>}
    {/* The drawer covers the work, so the keyboard stays in the drawer. */}
    <div className="if-main" inert={side.narrow && side.open}>
    {!native && !presenting && <header className="if-ui if-top" data-editing={directing || undefined}>
      {menu}<strong><Kind size={17} strokeWidth={1.75} /><Title title={draft.title} /></strong>
      <Presence seats={seats} />
      <small role="status">{status}</small>
      {/* A saved work keeps itself. The button is for a first save, and for trying again after a failure. */}
      {editable && !conflict && (!room || error) && <button className="is-share is-line" type="button" onClick={() => void session.save()} disabled={blocked}><span>{room ? '保存草稿' : '保存到我的空间'}</span></button>}
      <span className="if-edit-bar" ref={setBar} />
      {collaboration}
    </header>}
    <main className={'if-surface' + (phone && !native && !presenting ? ' is-phone' : '')}>
      <InspectContext.Provider value={directable ? page : undefined}><Surface key={refresh} draftRef={nativeDraft}
        project={native || draft.kind !== preview.kind ? draft : preview} room={room} readOnly={readOnly} localPreview={!editable}
        margin={beside && <Suspense fallback={null}>
          {/* The space stays when the cards hide, so the text never moves sideways under the pointer. */}
          {panel !== 'comments' && <Margin session={session} selection={selection} clear={unselect} />}</Suspense>}
        actions={native && collaboration} menu={menu} presenting={presenting}
        threads={threads} onThread={id => setFocus({ id })} onAnnotate={native && room && !presenting && access !== 'read' ? annotate : undefined}
        onChange={session.change} onReload={session.reload} onPending={session.onPending} onSnapshot={session.onSnapshot} /></InspectContext.Provider>
      {!native && room && access !== 'read' && !presenting && !directing && !pointing && <WordsBar annotate={annotate} />}
      {talkable && !directing && <Picker on={pointing} board={draft.kind === 'board'} threads={draft.kind === 'board' || beside ? undefined : threads}
        annotate={({ anchor, quote, label }) => annotate(anchor, quote, label)} openThread={id => setFocus({ id })} />}
      {room && !beside && !presenting && !directing && panel !== 'comments' && <Suspense fallback={null}><Beside session={session} selection={selection} clear={unselect} focus={focus} draft={written} answering={pointing && !matchMedia('(pointer: coarse)').matches} /></Suspense>}
      {directable && directed && <Suspense fallback={null}><DirectEdit link={page} kind={draft.kind as 'html' | 'react' | 'bundle'} room={room}
        shared={shared} active={directing && !presenting} presenting={presenting} slot={bar} count={count} done={() => direct(false)} closable={side.narrow} text={draft.files['index.html'] ?? ''} rewrite={session.rewrite} hand={hand} /></Suspense>}
    </main></div>
    <div className="if-ui">
      {presenting ? <button className="if-exit" title="退出演示" aria-label="退出演示" onClick={exitPresentation}>
        <Close trigger="auto" size={17} />
      </button> : <>
        {panel && <Sheet title={panel === 'members' && session.canInvite ? '邀请协作' : panels[panel]} center={spaceWide.has(panel)} close={close}>
          <Suspense fallback={<Rows label="正在打开" />}>{content()}</Suspense>
        </Sheet>}
        {session.visit && !conflict && !error && <div className="if-visit" role="status"><i aria-hidden="true" />{session.visit}
          {editable && session.visitFrom !== undefined && panel !== 'versions' && <button type="button" onClick={() => { const from = session.visitFrom!, by = session.visit!.replace(/ 更新了作品$/, ''); open('versions'); setSince({ from, by }) }}>看改动</button>}</div>}
        {(conflict || error) && panel !== 'reload' && <div className="if-alert" role="alert">
          {conflict ? <>其他人保存了新版本。<button className="if-secondary" onClick={() => open('reload')}>读取最新版本</button></> : error}
        </div>}
      </>}
    </div>
    {settings && <Suspense fallback={null}><Settings part={settings} roomId={room?.id} close={() => arrange(undefined)} /></Suspense>}
  </RenameContext.Provider></ReviewContext.Provider>
}
