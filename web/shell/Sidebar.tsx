import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode, type RefObject } from 'react'
import {
  Bot, Check, ChevronDown, ChevronRight, Ellipsis, FolderInput, FolderPlus, Inbox, LayoutTemplate, PanelLeftClose, PanelLeftOpen,
  Pencil, Plug, Plus, Search, Settings2, Trash2, Upload, X, type LucideIcon,
} from 'lucide-react'
import type { RoomSummary } from '../../src/platform'
import { workspaceApi as api, type Space, type WorkspaceInfo } from '../workspace-api'
import { readPreference, writePreference } from './api'
import { create, type Kind } from './create'
import { when } from './discussion'
import { latestFace, useFace, type Face } from './face'
import { kindIcons } from './kinds'
import { tint } from '../native/mark'
import { useWays } from '../login/open'
import { Popover } from './Popover'
import { useDirectory, type Directory, type Notice } from './space'
import './sidebar.css'

export type Row = { id: string; label: string; icon: LucideIcon; note?: string; alert?: boolean; disabled?: boolean; run: () => void }
/** With `done`, the list stays for a moment to say it worked, unless `run` fails. */
export type Action = { label: string; icon: LucideIcon; done?: string; run: () => unknown }
type Found = RoomSummary & { excerpt?: string }
export type { Notice }
const kinds: [Kind, string, LucideIcon][] = [['document', '文档', kindIcons.document], ['board', '白板', kindIcons.board],
  ['html', '网页', kindIcons.html], ['react', '应用', kindIcons.react], ['bundle', '上传 ZIP', Upload]]
const address = (id: string, key?: string) => '/room/' + id + (key ? '#edit=' + encodeURIComponent(key) : '')
const canEdit = (space?: Space) => space?.role === 'owner' || space?.role === 'edit'

/** Wide screens keep the last choice. A narrow one opens the list over the work and closes it again. */
export function useSidebar() {
  const [narrow, fit] = useState(() => innerWidth < 760)
  const [wanted, want] = useState(() => (readPreference('sidebar') || (innerWidth >= 1100 ? 'open' : 'rail')) === 'open')
  const [drawer, draw] = useState(false)
  useEffect(() => {
    const measure = () => fit(innerWidth < 760)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const open = narrow ? drawer : wanted
  const toggle = useCallback((next?: boolean) => {
    if (innerWidth < 760) return draw(old => next ?? !old)
    want(old => { writePreference('sidebar', next ?? !old ? 'open' : 'rail'); return next ?? !old })
  }, [])
  return { narrow, open, toggle, width: narrow ? 0 : open ? 264 : 56 }
}

/** A name written where it stands. Enter or leaving keeps it, Escape keeps the old one. */
function Naming({ label, value = '', done }: { label: string; value?: string; /** `key` is true when the keyboard ended it and has nowhere to be. */ done: (name: string | undefined, key: boolean) => void }) {
  const byKey = useRef(false)
  return <input autoFocus className="is-naming" aria-label={label} placeholder={label} maxLength={label === '作品名称' ? 120 : 60} defaultValue={value}
    onFocus={event => event.target.select()} onBlur={event => done(event.target.value.trim() || undefined, byKey.current)} onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape') { event.stopPropagation(); event.currentTarget.value = '' }
      if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); byKey.current = true; event.currentTarget.blur() }
    }} />
}
const focusSoon = (target: RefObject<HTMLElement | null>) => requestAnimationFrame(() => target.current?.focus())

/** The mark and the space in one place. Pressing it changes which space the list shows. */
function Spaces({ info, space, pick, addSpace }: { info: WorkspaceInfo; space?: Space; pick: Directory['pick']; addSpace: Directory['addSpace'] }) {
  const [open, toggle] = useState(false)
  const [adding, add] = useState(false)
  const [error, report] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const close = () => { toggle(false); add(false); report('') }
  const make = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void addSpace(String(new FormData(event.currentTarget).get('name'))).then(close, error => report((error as Error).message))
  }
  return <div className="is-space">
    <button type="button" ref={trigger} aria-haspopup="true" aria-expanded={open} aria-label={'切换空间，现在是 ' + (space?.name ?? '')} onClick={() => open ? close() : toggle(true)}>
      <img src="/inkflow.svg" width="26" height="26" alt="" />
      <strong>{space?.name ?? 'inkFlow'}</strong><ChevronDown size={14} />
    </button>
    {open && <Popover anchor={trigger} close={close} label="空间" role="group">
      {info.workspaces.map(item => <button type="button" key={item.id} aria-pressed={item.id === space?.id} onClick={() => { close(); trigger.current?.focus(); void pick(item.id) }}>
        <span>{item.name}</span>{item.id === space?.id && <Check size={15} />}</button>)}
      <div>
        {adding ? <form onSubmit={make}><input name="name" autoFocus required maxLength={60} aria-label="空间名称" placeholder="空间名称，按回车创建" /></form>
          : <button type="button" className="is-more" onClick={() => add(true)}><Plus size={14} /><span>新建空间</span></button>}
        {error && <p role="alert">{error}</p>}
        <a href="/">返回首页</a>
      </div>
    </Popover>}
  </div>
}

/** The plus: what can be made. Inside a project there is only the kind of work to choose. */
function New({ className, label, size, make, more, beside }: {
  className: string
  label: string
  size: number
  make: (kind: Kind) => void
  more?: { project?: () => void; templates?: () => void }
  beside?: boolean
}) {
  const [open, toggle] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const choose = (work: () => void) => () => { toggle(false); trigger.current?.focus(); work() }
  return <>
    <button type="button" ref={trigger} className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => toggle(!open)}>
      <Plus size={size} strokeWidth={1.75} /></button>
    {open && <Popover anchor={trigger} beside={beside} close={() => toggle(false)} label={label}>
      {kinds.map(([kind, name, Icon]) => <button type="button" role="menuitem" key={kind} onClick={choose(() => make(kind))}><Icon size={15} strokeWidth={1.75} /><span>{name}</span></button>)}
      {(more?.project || more?.templates) && <div>
        {more.project && <button type="button" role="menuitem" onClick={choose(more.project)}><FolderPlus size={15} strokeWidth={1.75} /><span>新建项目</span></button>}
        {more.templates && <button type="button" role="menuitem" onClick={choose(more.templates)}><LayoutTemplate size={15} strokeWidth={1.75} /><span>从模板或文件…</span></button>}
      </div>}
    </Popover>}
  </>
}

type WorkProps = {
  item: Pick<RoomSummary, 'id' | 'title' | 'kind'>
  /** Given for the work on screen, which has its actions under it. */
  face?: Face
  /** The projects it could move to. */
  elsewhere: Space['projects']
  move: (project: string) => void
  drag?: (on: boolean) => void
  rail: boolean
  /** Opens the narrow strip, where a name cannot be written. */
  expand: () => void
  /** Before anything here takes the person elsewhere. */
  leave: () => void
}

/** One work in the list. The one on screen is the same row, so nothing is redrawn when another is opened. */
function Work({ item, face, elsewhere, move, drag, rail, expand, leave }: WorkProps) {
  const [menu, show] = useState<'actions' | 'move'>()
  const [naming, name] = useState(false)
  const [did, say] = useState('')
  const link = useRef<HTMLAnchorElement>(null), dots = useRef<HTMLButtonElement>(null)
  const title = (face?.title ?? item.title) || '未命名', Icon = kindIcons[face?.kind ?? item.kind]
  const rename = face?.rename, actions = face?.actions ?? []
  const more = !!rename || actions.length > 0 || elsewhere.length > 0
  const anchor = rail ? link : dots
  const close = () => { show(undefined); say('') }
  const finish = () => { close(); anchor.current?.focus() }
  useEffect(() => {
    if (!did) return
    const timer = setTimeout(finish, 900)
    return () => clearTimeout(timer)
  }, [did])
  // Another work took the screen. Nothing stays half open on this one.
  useEffect(() => { if (!face) { close(); name(false) } }, [!face])
  const choose = ({ label, done, run }: Action) => () => {
    if (!done) { finish(); leave(); void latestFace()?.actions.find(action => action.label === label)?.run(); return }
    void Promise.resolve(latestFace()?.actions.find(action => action.label === label)?.run()).then(() => say(label), finish)
  }
  const renamed = (next: string | undefined, key: boolean) => {
    name(false)
    if (next && next !== title) latestFace()?.rename?.(next)
    if (key) focusSoon(link)
  }
  return <>
    <div className="is-work" data-current={face ? true : undefined}>
      {naming && !rail ? <div className="is-row" data-active><Icon size={17} strokeWidth={1.75} /><Naming label="作品名称" value={face?.title} done={renamed} /></div>
        : <a ref={link} className="is-row" href={item.id ? address(item.id, face?.room?.key) : location.href} data-active={face ? true : undefined} aria-current={face ? 'page' : undefined}
          title={rail ? title : undefined} aria-haspopup={rail && face && more ? 'menu' : undefined} draggable={!!drag || undefined}
          onDragStart={event => { event.dataTransfer.setData('application/x-inkflow-work', item.id); event.dataTransfer.effectAllowed = 'move'; drag?.(true) }} onDragEnd={() => drag?.(false)}
          onDoubleClick={() => rename && name(true)} onClick={event => {
            // In the narrow strip there are no dots, so the icon of the open work holds its list.
            if (rail && face && more) { event.preventDefault(); show(menu ? undefined : 'actions') }
            else if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !face) leave()
          }}><Icon size={17} strokeWidth={1.75} /><span>{title}</span></a>}
      {more && !rail && !naming && <button type="button" ref={dots} className="is-dots" aria-label={'更多操作：' + title} title="更多操作" aria-haspopup="menu" aria-expanded={!!menu} onClick={() => menu ? close() : show('actions')}><Ellipsis size={16} /></button>}
      {menu && <Popover anchor={anchor} beside={rail} close={close} label={menu === 'move' ? '移到' : '更多操作'}>
        {menu === 'move' ? <><small>移到</small>{elsewhere.map(project => <button type="button" role="menuitem" key={project.id} onClick={() => { finish(); move(project.id) }}><span>{project.name}</span></button>)}</>
          : <>
            {rename && <button type="button" role="menuitem" onClick={() => { close(); if (rail) expand(); name(true) }}><Pencil size={15} strokeWidth={1.75} /><span>重命名</span></button>}
            {actions.map(action => { const Mark = did === action.label ? Check : action.icon; return <button type="button" role="menuitem" key={action.label} onClick={choose(action)}>
              <Mark size={15} strokeWidth={1.75} /><span aria-live="polite">{did === action.label ? action.done : action.label}</span></button> })}
            {elsewhere.length > 0 && <button type="button" role="menuitem" onClick={() => show('move')}><FolderInput size={15} strokeWidth={1.75} /><span>移到…</span></button>}
          </>}
      </Popover>}
    </div>
    {/* Saved is the normal state. The line appears when there is something else to know. */}
    {face?.status && <p className="is-status">{face.status}</p>}
    {!!face?.rows.length && <div className="is-tree">{face.rows.map(({ id, label, icon: Mark, note, alert, disabled }) => <button type="button" key={id} className="is-row" data-alert={alert || undefined}
      aria-label={label} title={rail ? label : undefined} aria-expanded={id === 'present' || id === 'source' ? undefined : id === face.active} data-active={id === face.active || undefined} disabled={disabled}
      onClick={() => { leave(); latestFace()?.rows.find(row => row.id === id)?.run() }}><Mark size={17} strokeWidth={1.75} /><span>{label}</span>{note && <small>{note}</small>}{alert && <i />}</button>)}</div>}
  </>
}

type ProjectProps = {
  project: Space['projects'][number]
  open: boolean
  fold: () => void
  editable: boolean
  count: number
  only: boolean
  make: (kind: Kind) => void
  rename: (name: string) => void
  remove: () => void
  /** A work dragged from another project can land here. */
  take: () => string | undefined
  drop: (work: string) => void
  children: ReactNode
}

function Project({ project, open, fold, editable, count, only, make, rename, remove, take, drop, children }: ProjectProps) {
  const [menu, show] = useState<'actions' | 'sure' | 'full'>()
  const [naming, name] = useState(false)
  const [over, hover] = useState(false)
  const row = useRef<HTMLButtonElement>(null), dots = useRef<HTMLButtonElement>(null)
  const offered = (event: DragEvent) => editable && take() !== undefined
  return <div className="is-project" data-over={over || undefined}
    onDragOver={event => { if (!offered(event)) return; event.preventDefault(); hover(true) }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) hover(false) }}
    onDrop={event => { hover(false); const work = take(); if (!work) return; event.preventDefault(); drop(work) }}>
    <div className="is-folder">
      {naming ? <div className="is-row"><ChevronRight size={15} /><Naming label="项目名称" value={project.name} done={(next, key) => { name(false); if (next && next !== project.name) rename(next); if (key) focusSoon(row) }} /></div>
        : <button type="button" ref={row} className="is-row" aria-expanded={open} onClick={fold}><ChevronRight size={15} /><span>{project.name}</span></button>}
      {editable && !naming && <>
        <button type="button" ref={dots} className="is-dots" aria-label={'项目「' + project.name + '」更多操作'} title="更多操作" aria-haspopup="menu" aria-expanded={!!menu} onClick={() => show(menu ? undefined : 'actions')}><Ellipsis size={16} /></button>
        <New className="is-dots" size={16} label={'在「' + project.name + '」里新建'} make={make} />
      </>}
      {menu && <Popover anchor={dots} close={() => show(undefined)} label="项目">
        {menu === 'full' ? <p role="status">{count ? '里面还有作品。先把它们移到别处，再删除。' : '空间里至少要留一个项目。'}</p>
          : menu === 'sure' ? <button type="button" role="menuitem" onClick={() => { show(undefined); remove() }}><Trash2 size={15} strokeWidth={1.75} /><span>确认删除</span></button>
          : <>
            <button type="button" role="menuitem" onClick={() => { show(undefined); name(true) }}><Pencil size={15} strokeWidth={1.75} /><span>重命名</span></button>
            <button type="button" role="menuitem" onClick={() => show(count || only ? 'full' : 'sure')}><Trash2 size={15} strokeWidth={1.75} /><span>删除</span></button>
          </>}
      </Popover>}
    </div>
    {open && <div className="is-works">{children}{!count && <p className="is-none">还没有作品</p>}</div>}
  </div>
}

/** What stands beside every work. It is drawn once and stays while works change. */
export function Sidebar({ side, id }: { side: ReturnType<typeof useSidebar>; /** The work on screen. */ id?: string }) {
  const latest = useFace()
  // Until the new work has spoken, the old one has nothing to say about it.
  const face = latest && latest.room?.id === id ? latest : undefined
  const tree = useDirectory(id)
  const { info, space, list, here, project, notices, fold, change, move } = tree
  const ways = useWays()
  const unbound = !!info?.user.temporary && !!ways?.any
  const [query, search] = useState('')
  const [found, show] = useState<Found[]>()
  const [adding, add] = useState(false)
  const [making, tell] = useState<{ text: string; failed?: boolean }>()
  const panel = useRef<HTMLElement>(null), dragged = useRef<RoomSummary>(undefined)
  const { narrow, toggle } = side, rail = !side.open, fresh = notices.filter(item => !item.seen).length
  // What went wrong belongs to the work it happened on.
  useEffect(() => tell(undefined), [id])
  // One person keeps one name, in the member list and on the page.
  useEffect(() => { if (info) latestFace()?.known(info.user.name) }, [info?.user.name, !!face])
  useEffect(() => { if (face?.title) change(face.room?.id ?? '', { title: face.title, kind: face.kind }) }, [face?.title, face?.kind])
  useEffect(() => {
    show(undefined)
    if (!query.trim()) return
    let current = true
    const timer = setTimeout(() => api<{ rooms: Found[] }>('rooms?q=' + encodeURIComponent(query.trim())).then(result => { if (current) show(result.rooms) }, () => { if (current) show([]) }), 220)
    return () => { current = false; clearTimeout(timer) }
  }, [query])
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === '\\') { event.preventDefault(); toggle() }
      if (event.key === 'Escape' && narrow && side.open && !event.defaultPrevented) toggle(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [toggle, narrow, side.open])
  useEffect(() => {
    if (!narrow || !side.open) return
    panel.current?.focus()
    // Unless a panel took the keyboard, closing gives it back to the menu button.
    return () => { if (document.activeElement === document.body) document.querySelector<HTMLElement>('.if-open')?.focus() }
  }, [narrow, side.open])
  // Opening and closing swap one button for another. The keyboard follows.
  const knob = useRef<HTMLButtonElement>(null), pressed = useRef(false)
  useEffect(() => { if (pressed.current) knob.current?.focus(); pressed.current = false }, [side.open])
  const flip = () => { pressed.current = !narrow; toggle() }
  const leave = useCallback(() => { if (innerWidth < 760) toggle(false) }, [toggle])
  const run = (work: () => void) => () => { leave(); work() }

  // Where someone may only read, what they make goes to a space of theirs.
  const own = canEdit(space) ? project : info?.workspaces.find(canEdit)?.projects[0]?.id
  async function make(kind: Kind, into = own) {
    let slow: ReturnType<typeof setTimeout> | undefined, failed = false
    // Only a slow one is worth a word.
    await create(kind, (text, bad) => {
      clearTimeout(slow)
      if (bad) { failed = true; tell({ text, failed: true }) } else slow = setTimeout(() => tell({ text }), 200)
    }, into)
    clearTimeout(slow)
    if (!failed) { tell(undefined); leave() }
  }
  const addProject = () => { if (rail) toggle(true); search(''); add(true) }
  const more = { project: canEdit(space) ? addProject : undefined, templates: face?.create ? () => { leave(); latestFace()?.create?.() } : undefined }

  if (narrow && !side.open) return null
  const row = ({ id, label, icon: Icon, note, alert, run: work }: Row) => <button type="button" key={id} className="is-row" data-alert={alert || undefined} aria-label={label} title={rail ? label : undefined}
    aria-description={alert ? note + ' 条未读' : undefined} aria-expanded={id === face?.active} data-active={id === face?.active || undefined} onClick={run(work)}>
    <Icon size={17} strokeWidth={1.75} /><span>{label}</span>{note && <small>{note}</small>}{alert && <i />}</button>
  const panelRow = (name: 'mentions' | 'connections' | 'agents', label: string, icon: LucideIcon, note?: string) =>
    row({ id: name, label, icon, note, alert: !!note, run: () => latestFace()?.open(name) })
  const writable = canEdit(space) && space!.projects.length > 1
  const expand = () => toggle(true)
  const work = (item: RoomSummary) => <Work key={item.id} item={item} face={item.id === id ? face : undefined} rail={rail} expand={expand} leave={leave}
    elsewhere={writable ? space!.projects.filter(other => other.id !== item.projectId) : []} move={to => void move(item.id, to)}
    drag={writable ? on => { dragged.current = on ? item : undefined } : undefined} />
  // A work with no place in the list stands above it: a local draft, someone else's link, or another space than the one chosen.
  const alone = face && face.title && !here && (info === null || !!list && list.read === id)
  const header = <header>
    {side.open ? <>{info ? <Spaces info={info} space={space} pick={tree.pick} addSpace={tree.addSpace} />
      : <a href="/" aria-label="inkFlow 首页"><img src="/inkflow.svg" width="26" height="26" alt="" /><strong>inkFlow</strong></a>}
      <New className="if-icon" size={18} label="新建" make={kind => void make(kind)} more={more} />
      <button type="button" ref={knob} className="if-icon" aria-label="收起侧边栏" title="收起侧边栏 · ⌘ / Ctrl \\" onClick={flip}>
        {narrow ? <X size={18} /> : <PanelLeftClose size={17} strokeWidth={1.75} />}</button></>
      : <button type="button" ref={knob} className="is-mark" aria-label="展开侧边栏" title="展开侧边栏 · ⌘ / Ctrl \\" onClick={flip}>
        <img src="/inkflow.svg" width="26" height="26" alt="" /><PanelLeftOpen size={18} strokeWidth={1.75} /></button>}
  </header>

  return <>
    {narrow && <div className="is-shade" onClick={() => toggle(false)} />}
    <aside ref={panel} tabIndex={-1} className="if-ui if-side" data-rail={rail || undefined} data-drawer={narrow || undefined} aria-label="inkFlow">
      {header}
      {/* Closed, the plus takes the place of the search field, so nothing below has to move. */}
      {rail ? <New className="is-row" size={17} beside label="新建" make={kind => void make(kind)} more={more} />
        : info && <label className="is-find"><Search size={16} strokeWidth={1.75} />
        <input type="search" aria-label="搜索作品" placeholder="搜索" maxLength={100} value={query} onChange={event => search(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape' && query) { event.stopPropagation(); search('') } }} /></label>}
      {(making || tree.error) && !rail && <p className="is-say" role={making?.failed || tree.error ? 'alert' : 'status'}>{making?.text ?? tree.error}</p>}
      <div className="is-body">
        {query.trim() ? <section aria-label="搜索结果"><h2>搜索结果</h2>
          {!found ? <p role="status">正在搜索…</p> : found.length ? found.map(item => { const Icon = kindIcons[item.kind]; return <a key={item.id} className="is-row" href={address(item.id)}
            data-active={item.id === id || undefined} aria-current={item.id === id ? 'page' : undefined} onClick={leave}>
            <Icon size={17} strokeWidth={1.75} /><span>{item.title}{item.excerpt && <em>{item.excerpt}</em>}</span>{!item.excerpt && <small>{when(item.updatedAt)}</small>}</a> })
            : <p role="status">没有找到「{query.trim()}」。</p>}</section> : <>
          {info && <section>{panelRow('mentions', 'Inbox', Inbox, fresh ? String(fresh) : undefined)}</section>}
          {alone && <section><Work item={{ id: id ?? '', title: face.title, kind: face.kind }} face={face} elsewhere={[]} move={() => {}} rail={rail} expand={expand} leave={leave} /></section>}
          {space && <section aria-label="项目">
            <h2>项目</h2>
            {space.projects.map(item => {
              const inside = list?.rooms.filter(room => room.projectId === item.id) ?? []
              const open = tree.open[item.id] ?? space.projects.length === 1
              // In the narrow strip only the work on screen shows, whether its project is folded or not.
              return <Project key={item.id} project={item} open={open || rail && here?.projectId === item.id} fold={() => fold(item.id, !open)}
                editable={canEdit(space)} count={inside.length} only={space.projects.length === 1} make={kind => { fold(item.id, true); void make(kind, item.id) }}
                rename={name => void tree.renameProject(item.id, name)} remove={() => void tree.removeProject(item.id)}
                take={() => dragged.current && dragged.current.projectId !== item.id ? dragged.current.id : undefined} drop={room => void move(room, item.id)}>
                {list ? inside.map(work) : null}
              </Project>
            })}
            {adding && <div className="is-row"><FolderPlus size={15} /><Naming label="项目名称" done={name => { add(false); if (name) void tree.addProject(name) }} /></div>}
          </section>}
        </>}
      </div>
      {info && <footer>
        {panelRow('connections', '连接器', Plug)}
        {panelRow('agents', '连接 AI 助手', Bot)}
        <button type="button" className="is-me" aria-label={'设置，你是 ' + info.user.name + (unbound ? '，未绑定邮箱' : '')} title={unbound ? '未绑定邮箱' : side.open ? undefined : '设置'} aria-haspopup="dialog" onClick={run(() => latestFace()?.settings())}>
          <b aria-hidden="true" style={{ background: tint(info.user.name) }}>{Array.from(info.user.name)[0]}</b><span>{info.user.name}</span>{unbound && <small>未绑定</small>}<Settings2 size={16} strokeWidth={1.75} /></button>
      </footer>}
    </aside>
  </>
}

export function Mentions({ room }: { room?: string }) {
  const [items, show] = useState<Notice[]>()
  useEffect(() => { void api<{ mentions: Notice[] }>('mentions').then(result => show(result.mentions), () => show([])) }, [])
  if (!items) return <p role="status">正在读取…</p>
  if (!items.length) return <p role="status">有人在文档或评论里 @ 你时，会出现在这里。</p>
  return <div className="is-notices">{items.map(item => <a key={item.room} href={'/room/' + item.room} aria-current={item.room === room ? 'page' : undefined} data-fresh={!item.seen || undefined}>
    <strong>{item.author} 在《{item.title}》提到你</strong><span>{item.excerpt}</span><small>{when(new Date(item.created * 1000).toISOString())}</small></a>)}</div>
}
