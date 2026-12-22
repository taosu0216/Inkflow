import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import {
  AtSign, Bot, Check, ChevronsUpDown, PanelLeftClose, PanelLeftOpen, Plug, Plus, Search, Users, X, type LucideIcon,
} from 'lucide-react'
import type { RoomSummary } from '../../src/platform'
import { roleName, workspaceApi as api, type WorkspaceInfo } from '../workspace-api'
import { destinationFor, readPreference, rememberDestination, writePreference } from './api'
import { when } from './discussion'
import { kindIcons } from './kinds'
import './sidebar.css'

export type Row = { id: string; label: string; icon: LucideIcon; note?: string; alert?: boolean; disabled?: boolean; run: () => void }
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

function Spaces({ info, project, pick, manage, load }: { info: WorkspaceInfo; project?: string; pick: (id: string) => Promise<void>; manage: () => void; load: () => Promise<void> }) {
  const [open, toggle] = useState(false)
  const [adding, add] = useState('')
  const [error, report] = useState('')
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  // The list takes its buttons with it, so the keyboard goes back to what opened it.
  const close = () => { toggle(false); trigger.current?.focus() }
  const space = info.workspaces.find(item => item.projects.some(p => p.id === project)) ?? info.workspaces[0]
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) toggle(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const attempt = (work: () => Promise<unknown>) => { report(''); void work().then(() => { close(); add('') }, error => report((error as Error).message)) }
  return <div className="is-space" ref={root} onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); close() } }}>
    <button type="button" ref={trigger} aria-haspopup="true" aria-expanded={open} aria-label={'切换空间和项目，现在是 ' + space?.name + '，' + space?.projects.find(p => p.id === project)?.name} onClick={() => toggle(!open)}>
      <b aria-hidden="true">{Array.from(space?.name === '个人空间' ? info.user.name : space?.name ?? '')[0]}</b>
      <span>{space?.name}<small>{space?.projects.find(p => p.id === project)?.name}</small></span><ChevronsUpDown size={15} />
    </button>
    {open && <div className="is-spaces">
      {info.workspaces.map(item => <div key={item.id} role="group" aria-label={item.name}>
        <small>{item.name}</small>
        {item.projects.map(p => <button type="button" key={p.id} aria-pressed={p.id === project} onClick={() => attempt(() => pick(p.id))}><span>{p.name}</span>{p.id === project && <Check size={15} />}</button>)}
        {adding === item.id ? <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault()
          const name = new FormData(event.currentTarget).get('name')
          attempt(async () => { const made = await api<{ id: string }>('projects', 'POST', { name, workspace: item.id }); await load(); await pick(made.id) })
        }}><input name="name" autoFocus required maxLength={60} aria-label="项目名称" placeholder="项目名称，按回车创建" /></form>
          : (item.role === 'owner' || item.role === 'edit') && <button type="button" className="is-more" onClick={() => add(item.id)}><Plus size={14} /><span>新建项目</span></button>}
      </div>)}
      {error && <p role="alert">{error}</p>}
      <button type="button" className="is-more" onClick={() => { close(); manage() }}><span>管理空间与项目…</span></button>
    </div>}
  </div>
}

export function Sidebar({ side, room, title, kind, status, rows, active, open, create, known }: {
  side: ReturnType<typeof useSidebar>
  room?: { id: string; key: string }
  title: string
  kind: RoomSummary['kind']
  status: ReactNode
  rows: Row[]
  active?: string
  open: (panel: 'people' | 'connections' | 'agents' | 'mentions' | 'workspace') => void
  create: () => void
  /** The name on this person's account. */
  known: (name: string) => void
}) {
  const { info, project, rooms, notices, pick, load } = useSpace(room?.id, known)
  const [query, search] = useState('')
  const [found, show] = useState<Found[]>()
  const field = useRef<HTMLInputElement>(null), panel = useRef<HTMLElement>(null)
  const { narrow, toggle } = side, fresh = notices.filter(item => !item.seen).length
  const space = info?.workspaces.find(item => item.projects.some(p => p.id === project))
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
        {side.open ? <><a href="/" aria-label="inkFlow 首页"><img src="/inkflow.svg" width="26" height="26" alt="" /><strong>inkFlow</strong></a>
          <button type="button" ref={knob} className="if-icon" aria-label="收起侧边栏" title="收起侧边栏 · ⌘ / Ctrl \\" onClick={flip}>
            {narrow ? <X size={18} /> : <PanelLeftClose size={17} strokeWidth={1.75} />}</button></>
          : <button type="button" ref={knob} className="is-mark" aria-label="展开侧边栏" title="展开侧边栏 · ⌘ / Ctrl \\" onClick={flip}>
            <img src="/inkflow.svg" width="26" height="26" alt="" /><PanelLeftOpen size={18} strokeWidth={1.75} /></button>}
      </header>
      {info && <Spaces info={info} project={project} pick={pick} load={load} manage={run(() => open('workspace'))} />}
      <button type="button" className="is-new" title={side.open ? undefined : '新建作品'} onClick={run(create)}><Plus size={17} /><span>新建作品</span></button>
      {info && <label className="is-find" title={side.open ? undefined : '搜索作品'} onClick={() => { if (!side.open) { toggle(true); field.current?.focus() } }}><Search size={16} strokeWidth={1.75} />
        <input ref={field} type="search" aria-label="搜索作品" placeholder="搜索标题和正文" maxLength={100} value={query} onChange={event => search(event.target.value)} onFocus={() => { if (!side.open) toggle(true) }}
          onKeyDown={event => { if (event.key === 'Escape' && query) { event.stopPropagation(); search('') } }} /></label>}
      <div className="is-body">
        {query.trim() ? <section aria-label="搜索结果"><h2>搜索结果</h2>
          {!found ? <p role="status">正在搜索…</p> : found.length ? found.map(work) : <p role="status">没有找到「{query.trim()}」。</p>}</section> : <>
          {info && <section>{row({ id: 'mentions', label: '提到我的', icon: AtSign, note: fresh ? String(fresh) : undefined, alert: fresh > 0, run: () => open('mentions') })}</section>}
          <section aria-label="当前作品">
            <h2>当前作品</h2>
            <div className="is-row is-current" title={side.open ? undefined : title}><Kind size={17} strokeWidth={1.75} /><span>{title}</span></div>
            {/* Saved is the normal state. The line appears when there is something else to know. */}
            {status !== '已保存' && <p className="is-status">{status}</p>}
            <div className="is-tree">{rows.map((item, index) => row(item, index + 2))}</div>
          </section>
          {side.open && others.length > 0 && <section aria-label="最近作品"><h2>最近作品</h2>{others.slice(0, 40).map(work)}</section>}
          {side.open && info && rooms && !others.length && <p>同一项目里的其他作品会列在这里。</p>}
        </>}
      </div>
      {info && <footer>
        {row({ id: 'connections', label: '连接器', icon: Plug, run: () => open('connections') })}
        {row({ id: 'agents', label: '连接 AI 助手', icon: Bot, run: () => open('agents') })}
        <button type="button" className="is-me" aria-label={'空间成员，你是 ' + info.user.name} title={side.open ? undefined : '空间成员'} aria-expanded={active === 'people'} onClick={run(() => open('people'))}>
          <b aria-hidden="true">{Array.from(info.user.name)[0]}</b><span>{info.user.name}<small>{space && roleName[space.role]}</small></span><Users size={16} strokeWidth={1.75} /></button>
      </footer>}
    </aside>
  </>
}

export function Mentions({ room }: { room?: string }) {
  const [items, show] = useState<Notice[]>()
  useEffect(() => { void api<{ mentions: Notice[] }>('mentions').then(result => show(result.mentions), () => show([])) }, [])
  if (!items) return <p role="status">正在读取…</p>
  if (!items.length) return <p role="status">还没有人提到你。别人在文档或评论里输入 @ 选你的名字后，会出现在这里。</p>
  return <div className="is-notices">{items.map(item => <a key={item.room} href={'/room/' + item.room} aria-current={item.room === room ? 'page' : undefined} data-fresh={!item.seen || undefined}>
    <strong>{item.author} 在《{item.title}》提到你</strong><span>{item.excerpt}</span><small>{when(new Date(item.created * 1000).toISOString())}</small></a>)}</div>
}
