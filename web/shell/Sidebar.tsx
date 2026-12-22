import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as Press } from 'react'
import {
  Bot, Check, ChevronDown, Ellipsis, Inbox, PanelLeftClose, PanelLeftOpen, Pencil, Plug, Plus, Search, Settings2, X, type LucideIcon,
} from 'lucide-react'
import type { RoomSummary } from '../../src/platform'
import { workspaceApi as api, type WorkspaceInfo } from '../workspace-api'
import { destinationFor, readPreference, rememberDestination, writePreference } from './api'
import { when } from './discussion'
import { kindIcons } from './kinds'
import { tint } from '../native/mark'
import { useWays } from '../login/open'
import './sidebar.css'

export type Row = { id: string; label: string; icon: LucideIcon; note?: string; alert?: boolean; disabled?: boolean; run: () => void }
/** With `done`, the list stays for a moment to say it worked, unless `run` fails. */
export type Action = { label: string; icon: LucideIcon; done?: string; run: () => unknown }
type Found = RoomSummary & { excerpt?: string }
export type Notice = { room: string; title: string; excerpt: string; author: string; created: number; seen: number }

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

/** Only someone with an account has a space. Looking must not create one for a visitor. */
function useSpace(roomId: string | undefined, known: (name: string) => void) {
  const greet = useRef(known)
  greet.current = known
  const [info, know] = useState<WorkspaceInfo | null>()
  const [project, choose] = useState<string>()
  const [rooms, list] = useState<RoomSummary[]>()
  const [notices, notify] = useState<Notice[]>([])
  const load = useCallback(async () => {
    try {
      const next = await api<WorkspaceInfo>('session')
      know(next)
      greet.current(next.user.name)
      const at = destinationFor(roomId, next)
      choose(at)
      // Opening a work is reading what was said about it.
      if (roomId) await api('mentions/' + roomId, 'POST', {}).catch(() => {})
      const [works, named] = await Promise.all([api<{ rooms: RoomSummary[] }>('rooms?project=' + at), api<{ mentions: Notice[] }>('mentions')])
      list(works.rooms)
      notify(named.mentions)
    } catch { know(old => old ?? null) }
  }, [roomId])
  useEffect(() => {
    void load()
    const again = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', again)
    window.addEventListener('inkflow:space', again)
    return () => { document.removeEventListener('visibilitychange', again); window.removeEventListener('inkflow:space', again) }
  }, [load])
  async function pick(id: string) {
    choose(id)
    list(undefined)
    const next = await api<WorkspaceInfo>('session', 'PATCH', { activeProject: id })
    if (roomId) rememberDestination(roomId, id)
    know(next)
    list((await api<{ rooms: RoomSummary[] }>('rooms?project=' + id)).rooms)
  }
  return { info, project, rooms, notices, pick, load }
}

/** A small list under a button. It closes on Escape, on a press elsewhere and once something is chosen. */
function useMenu<Trigger extends HTMLElement>() {
  const [open, toggle] = useState(false)
  const root = useRef<HTMLDivElement>(null), trigger = useRef<Trigger>(null)
  // The list takes its buttons with it, so the keyboard goes back to what opened it.
  const close = () => { toggle(false); trigger.current?.focus() }
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) toggle(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return { open, toggle, close, trigger, box: { ref: root, onKeyDown: (event: Press) => { if (event.key === 'Escape' && open) { event.stopPropagation(); close() } } } }
}

/** The mark, the space and the project in one place. Pressing it changes where you are. */
function Spaces({ info, project, pick, load }: { info: WorkspaceInfo; project?: string; pick: (id: string) => Promise<void>; load: () => Promise<void> }) {
  const menu = useMenu<HTMLButtonElement>()
  const [adding, add] = useState('')
  const [error, report] = useState('')
  const space = info.workspaces.find(item => item.projects.some(p => p.id === project)) ?? info.workspaces[0]
  const here = space?.projects.find(p => p.id === project)?.name
  const attempt = (work: () => Promise<unknown>) => { report(''); void work().then(() => { menu.close(); add('') }, error => report((error as Error).message)) }
  const form = (what: string, make: (name: string) => Promise<string>) => <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name'))
    attempt(async () => { const id = await make(name); await load(); await pick(id) })
  }}><input name="name" autoFocus required maxLength={60} aria-label={what} placeholder={what + '，按回车创建'} /></form>
  return <div className="is-space" {...menu.box}>
    <button type="button" ref={menu.trigger} aria-haspopup="true" aria-expanded={menu.open} aria-label={'切换空间和项目，现在是 ' + space?.name + '，' + here} onClick={() => menu.toggle(!menu.open)}>
      <img src="/inkflow.svg" width="26" height="26" alt="" />
      {/* One project needs no second name. */}
      <strong>{space && space.projects.length > 1 ? here : space?.name}</strong><ChevronDown size={14} />
    </button>
    {menu.open && <div className="is-menu">
      {info.workspaces.map(item => <div key={item.id} role="group" aria-label={item.name}>
        <small>{item.name}</small>
        {item.projects.map(p => <button type="button" key={p.id} aria-pressed={p.id === project} onClick={() => attempt(() => pick(p.id))}><span>{p.name}</span>{p.id === project && <Check size={15} />}</button>)}
        {adding === item.id ? form('项目名称', async name => (await api<{ id: string }>('projects', 'POST', { name, workspace: item.id })).id)
          : (item.role === 'owner' || item.role === 'edit') && <button type="button" className="is-more" onClick={() => add(item.id)}><Plus size={14} /><span>新建项目</span></button>}
      </div>)}
      {error && <p role="alert">{error}</p>}
      <div>{adding === 'space' ? form('空间名称', async name => { const made = await api<{ id: string; project?: string }>('workspaces', 'POST', { name }); return made.project ?? made.id })
        : <button type="button" className="is-more" onClick={() => add('space')}><Plus size={14} /><span>新建空间</span></button>}
        <a href="/">返回首页</a></div>
    </div>}
  </div>
}

/** The work on screen: its name, and behind the dots what is seldom needed. */
function Current({ title, icon: Icon, open, rename, actions }: { title: string; icon: LucideIcon; open: boolean; rename?: (title: string) => void; actions: Action[] }) {
  const menu = useMenu<HTMLButtonElement>()
  const [naming, name] = useState(false)
  const [did, say] = useState('')
  useEffect(() => {
    if (!did) return
    const timer = setTimeout(() => { say(''); menu.close() }, 900)
    return () => clearTimeout(timer)
  }, [did])
  const choose = ({ label, done, run }: Action) => {
    if (!done) { menu.close(); void run(); return }
    void Promise.resolve(run()).then(() => say(label), () => menu.close())
  }
  const done = (input: HTMLInputElement) => { const next = input.value.trim(); name(false); if (next && next !== title) rename?.(next) }
  if (naming && open) return <div className="is-row is-current"><Icon size={17} strokeWidth={1.75} />
    <input autoFocus aria-label="作品名称" maxLength={120} defaultValue={title} onFocus={event => event.target.select()} onBlur={event => done(event.target)} onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Enter') event.currentTarget.blur()
      if (event.key === 'Escape') { event.stopPropagation(); event.currentTarget.value = title; event.currentTarget.blur() }
    }} /></div>
  return <div className="is-row is-current" title={open ? undefined : title} onDoubleClick={() => rename && name(true)} {...menu.box}>
    <Icon size={17} strokeWidth={1.75} /><span>{title}</span>
    {open && (rename || actions.length > 0) && <button type="button" ref={menu.trigger} className="is-dots" aria-label="更多操作" aria-haspopup="true" aria-expanded={menu.open} onClick={() => menu.toggle(!menu.open)}><Ellipsis size={17} /></button>}
    {menu.open && <div className="is-menu">
      {rename && <button type="button" onClick={() => { menu.toggle(false); name(true) }}><Pencil size={15} strokeWidth={1.75} /><span>重命名</span></button>}
      {actions.map(action => { const Mark = did === action.label ? Check : action.icon; return <button type="button" key={action.label} onClick={() => choose(action)}>
        <Mark size={15} strokeWidth={1.75} /><span aria-live="polite">{did === action.label ? action.done : action.label}</span></button> })}
    </div>}
  </div>
}

type SidebarProps = {
  side: ReturnType<typeof useSidebar>
  room?: { id: string; key: string }
  title: string
  kind: RoomSummary['kind']
  status?: string
  rows: Row[]
  actions: Action[]
  rename?: (title: string) => void
  active?: string
  open: (panel: 'connections' | 'agents' | 'mentions') => void
  settings: () => void
  create: () => void
  /** The name on this person's account. */
  known: (name: string) => void
}

function List({ side, room, title, kind, status, rows, actions, rename, active, open, settings, create, known }: SidebarProps) {
  const { info, project, rooms, notices, pick, load } = useSpace(room?.id, known)
  const ways = useWays()
  const unbound = !!info?.user.temporary && !!ways?.any
  const [query, search] = useState('')
  const [found, show] = useState<Found[]>()
  const panel = useRef<HTMLElement>(null)
  const { narrow, toggle } = side, fresh = notices.filter(item => !item.seen).length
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
  const run = (work: () => void) => () => { if (narrow) toggle(false); work() }
  // Each row's words appear a moment after the row above.
  const order = (index: number) => ({ '--i': index }) as CSSProperties
  const row = ({ id, label, icon: Icon, note, alert, disabled, run: work }: Row, index = 0) => <button type="button" key={id} style={order(index)} className="is-row" data-alert={alert || undefined} aria-label={label} title={side.open ? undefined : label}
    aria-description={alert ? note + ' 条未读' : undefined} aria-expanded={id === 'present' || id === 'source' ? undefined : id === active} data-active={id === active || undefined} disabled={disabled} onClick={run(work)}>
    <Icon size={17} strokeWidth={1.75} /><span>{label}</span>{note && <small>{note}</small>}{alert && <i />}</button>
  const work = (item: Found, index: number) => { const Icon = kindIcons[item.kind]; return <a key={item.id} style={order(Math.min(index, 8) + 4)} className="is-row" href={'/room/' + item.id} title={side.open ? undefined : item.title}>
    <Icon size={17} strokeWidth={1.75} /><span>{item.title}{item.excerpt && <em>{item.excerpt}</em>}</span>{!item.excerpt && <small>{when(item.updatedAt)}</small>}</a> }
  const Kind = kindIcons[kind], others = rooms?.filter(item => item.id !== room?.id) ?? []

  if (narrow && !side.open) return null
  return <>
    {narrow && <div className="is-shade" onClick={() => toggle(false)} />}
    <aside ref={panel} tabIndex={-1} className="if-ui if-side" data-rail={!side.open || undefined} data-drawer={narrow || undefined} aria-label="inkFlow">
      <header>
        {side.open ? <>{info ? <Spaces info={info} project={project} pick={pick} load={load} />
          : <a href="/" aria-label="inkFlow 首页"><img src="/inkflow.svg" width="26" height="26" alt="" /><strong>inkFlow</strong></a>}
          <button type="button" className="if-icon" aria-label="新建作品" title="新建作品" onClick={run(create)}><Plus size={18} strokeWidth={1.75} /></button>
          <button type="button" ref={knob} className="if-icon" aria-label="收起侧边栏" title="收起侧边栏 · ⌘ / Ctrl \\" onClick={flip}>
            {narrow ? <X size={18} /> : <PanelLeftClose size={17} strokeWidth={1.75} />}</button></>
          : <button type="button" ref={knob} className="is-mark" aria-label="展开侧边栏" title="展开侧边栏 · ⌘ / Ctrl \\" onClick={flip}>
            <img src="/inkflow.svg" width="26" height="26" alt="" /><PanelLeftOpen size={18} strokeWidth={1.75} /></button>}
      </header>
      {/* Closed, the plus takes the place of the search field, so nothing below has to move. */}
      {!side.open ? <button type="button" className="is-row" aria-label="新建作品" title="新建作品" onClick={run(create)}><Plus size={17} strokeWidth={1.75} /></button>
        : info && <label className="is-find"><Search size={16} strokeWidth={1.75} />
        <input type="search" aria-label="搜索作品" placeholder="搜索" maxLength={100} value={query} onChange={event => search(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape' && query) { event.stopPropagation(); search('') } }} /></label>}
      <div className="is-body">
        {query.trim() ? <section aria-label="搜索结果"><h2>搜索结果</h2>
          {!found ? <p role="status">正在搜索…</p> : found.length ? found.map(work) : <p role="status">没有找到「{query.trim()}」。</p>}</section> : <>
          {info && <section>{row({ id: 'mentions', label: 'Inbox', icon: Inbox, note: fresh ? String(fresh) : undefined, alert: fresh > 0, run: () => open('mentions') })}</section>}
          <section aria-label="当前作品">
            <h2>当前作品</h2>
            <Current title={title} icon={Kind} open={side.open} rename={rename} actions={actions} />
            {/* Saved is the normal state. The line appears when there is something else to know. */}
            {status && <p className="is-status">{status}</p>}
            <div className="is-tree">{rows.map((item, index) => row(item, index + 2))}</div>
          </section>
          {side.open && others.length > 0 && <section aria-label="最近作品"><h2>最近作品</h2>{others.slice(0, 40).map(work)}</section>}
        </>}
      </div>
      {info && <footer>
        {row({ id: 'connections', label: '连接器', icon: Plug, run: () => open('connections') })}
        {row({ id: 'agents', label: '连接 AI 助手', icon: Bot, run: () => open('agents') })}
        <button type="button" className="is-me" aria-label={'设置，你是 ' + info.user.name + (unbound ? '，未绑定邮箱' : '')} title={unbound ? '未绑定邮箱' : side.open ? undefined : '设置'} aria-haspopup="dialog" onClick={run(settings)}>
          <b aria-hidden="true" style={{ background: tint(info.user.name) }}>{Array.from(info.user.name)[0]}</b><span>{info.user.name}</span>{unbound && <small>未绑定</small>}<Settings2 size={16} strokeWidth={1.75} /></button>
      </footer>}
    </aside>
  </>
}

/** Typing changes the work many times a second and this list not at all. So it is drawn again only when something in it differs. */
const seen = ({ side, room, title, kind, status, rows, actions, rename, active }: SidebarProps) =>
  JSON.stringify([side.open, side.narrow, side.width, room?.id, title, kind, status, active, !!rename, rows.map(({ run, icon, ...row }) => row), actions.map(item => item.label)])
const Steady = memo(List, (before, after) => seen(before) === seen(after))
export function Sidebar(props: SidebarProps) {
  const now = useRef(props)
  now.current = props
  // The buttons outlive the drawing they came from, so each one asks for the latest work to do.
  return <Steady {...props} known={name => now.current.known(name)} open={panel => now.current.open(panel)} settings={() => now.current.settings()} create={() => now.current.create()}
    rename={props.rename && (title => now.current.rename?.(title))}
    rows={props.rows.map(row => ({ ...row, run: () => now.current.rows.find(item => item.id === row.id)?.run() }))}
    actions={props.actions.map(action => ({ ...action, run: () => now.current.actions.find(item => item.label === action.label)?.run() }))} />
}

export function Mentions({ room }: { room?: string }) {
  const [items, show] = useState<Notice[]>()
  useEffect(() => { void api<{ mentions: Notice[] }>('mentions').then(result => show(result.mentions), () => show([])) }, [])
  if (!items) return <p role="status">正在读取…</p>
  if (!items.length) return <p role="status">有人在文档或评论里 @ 你时，会出现在这里。</p>
  return <div className="is-notices">{items.map(item => <a key={item.room} href={'/room/' + item.room} aria-current={item.room === room ? 'page' : undefined} data-fresh={!item.seen || undefined}>
    <strong>{item.author} 在《{item.title}》提到你</strong><span>{item.excerpt}</span><small>{when(new Date(item.created * 1000).toISOString())}</small></a>)}</div>
}
