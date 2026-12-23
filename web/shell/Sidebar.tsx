import { Rows, SideRows } from './Wait'
import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent as Press, type ReactNode, type RefObject } from 'react'
import {
  ArrowDown, ArrowUp, Bot, Check, ChevronDown, ChevronRight, Ellipsis, FolderInput, FolderPlus, Inbox, LayoutTemplate, PanelLeftClose, PanelLeftOpen,
  Pencil, Pin, PinOff, Plug, Plus, Search, Settings2, Trash2, Upload, X, type LucideIcon,
} from 'lucide-react'
import Folder from 'kubai-icons-react/icons/folder'
import FolderOpen from 'kubai-icons-react/icons/folder-open'
import type { RoomSummary } from '../../src/platform'
import { workspaceApi as api, type Space, type WorkspaceInfo } from '../workspace-api'
import { readPreference, writePreference } from './api'
import { commands } from './commands'
import { create, type Kind } from './create'
import { when } from './discussion'
import { useDrag } from './drag'
import { leaveWork } from './leaving'
import { go } from './router'
import { offerUndo, restore, Trash } from './trash'
import { latestFace, useFace, type Face } from './face'
import { kindIcons } from './kinds'
import { tint } from '../native/mark'
import { useWays } from '../login/open'
import { openPalette, shortcut, usePalette, visited } from './summon'
import { Popover } from './Popover'
import { useDirectory, type Directory, type Notice } from './space'
import './sidebar.css'

export type Row = { id: string; label: string; icon: LucideIcon; note?: string; alert?: boolean; disabled?: boolean; run: () => void }
/** With `done`, the list stays for a moment to say it worked, unless `run` fails. */
export type Action = { label: string; icon: LucideIcon; done?: string; run: () => unknown }
export type { Notice }
/** What the list opens that is about the space rather than one work. */
export type Aside = 'mentions' | 'connections' | 'agents'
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
function Spaces({ info, space, pick, addSpace, deleted }: { info: WorkspaceInfo; space?: Space; pick: Directory['pick']; addSpace: Directory['addSpace']; /** Opens what was deleted here. */ deleted?: () => void }) {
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
        {deleted && <button type="button" onClick={() => { close(); trigger.current?.focus(); deleted() }}><Trash2 size={14} /><span>最近删除</span></button>}
        <a href="/">返回首页</a>
      </div>
    </Popover>}
  </div>
}

/** The plus: what can be made. Inside a project there is only the kind of work to choose. */
function New({ className, label, size, text, make, more, beside }: {
  className: string
  label: string
  size?: number
  /** Shown in place of the plus. */
  text?: string
  make: (kind: Kind) => void
  more?: { project?: () => void; templates?: () => void }
  beside?: boolean
}) {
  const [open, toggle] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const choose = (work: () => void) => () => { toggle(false); trigger.current?.focus(); work() }
  return <>
    <button type="button" ref={trigger} className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => toggle(!open)}>
      {text ?? <Plus size={size} strokeWidth={1.75} />}</button>
    {open && <Popover anchor={trigger} beside={beside} close={() => toggle(false)} label={label}>
      {kinds.map(([kind, name, Icon]) => <button type="button" role="menuitem" key={kind} onClick={choose(() => make(kind))}><Icon size={15} strokeWidth={1.75} /><span>{name}</span></button>)}
      {(more?.project || more?.templates) && <div>
        {more.project && <button type="button" role="menuitem" onClick={choose(more.project)}><FolderPlus size={15} strokeWidth={1.75} /><span>新建项目</span></button>}
        {more.templates && <button type="button" role="menuitem" onClick={choose(more.templates)}><LayoutTemplate size={15} strokeWidth={1.75} /><span>从模板或文件…</span></button>}
      </div>}
    </Popover>}
  </>
}

/** One step among its neighbours. A step that cannot be taken is left out. */
type Steps = { up?: () => void; down?: () => void }

function StepItems({ steps, take }: { steps: Steps; take: (step: () => void) => void }) {
  return <>{([['up', '上移', ArrowUp], ['down', '下移', ArrowDown]] as const).map(([way, label, Icon]) => <button type="button" role="menuitem" key={way}
    disabled={!steps[way]} onClick={() => take(steps[way]!)}><Icon size={15} strokeWidth={1.75} /><span>{label}</span></button>)}</>
}

type WorkProps = {
  item: Pick<RoomSummary, 'id' | 'title' | 'kind'> & { projectId?: string }
  /** Given for the work on screen, which has its actions under it. */
  face?: Face
  current: boolean
  /** Something else in the list is what is open, so this row is not marked. */
  quiet?: boolean
  /** The projects it could move to. */
  elsewhere: Space['projects']
  move: (project: string) => void
  steps?: Steps
  grab?: (event: Press<HTMLElement>) => void
  /** Whether it is pinned, and how to change that. */
  pin?: { on: boolean; toggle: () => void }
  /** This row is the one among the pins. */
  pinned?: boolean
  /** Deletes it. Left out for someone who may not. */
  discard?: () => void
  published?: boolean
  /** A plain press on the row that opens it. */
  opened?: () => void
  rail: boolean
  /** Opens the narrow strip, where a name cannot be written. */
  expand: () => void
  /** Before anything here takes the person elsewhere. */
  leave: () => void
}

/** One work in the list. The one on screen is the same row, so nothing is redrawn when another is opened. */
function Work({ item, face, current, quiet, elsewhere, move, steps, grab, pin, pinned, discard, published, opened, rail, expand, leave }: WorkProps) {
  const [menu, show] = useState<'actions' | 'move' | 'sure'>()
  const [naming, name] = useState(false)
  const [did, say] = useState('')
  const link = useRef<HTMLAnchorElement>(null), dots = useRef<HTMLButtonElement>(null)
  const known = face?.unread ? item : face ?? item, title = known.title || '未命名', Icon = kindIcons[known.kind]
  const rename = face?.rename, actions = face?.actions ?? []
  const more = !!rename || actions.length > 0 || elsewhere.length > 0 || !!steps || !!pin || !!discard
  const remove = () => { finish(); discard!() }
  // One row is marked: a view or a panel that is open takes the mark from the work.
  const deeper = !!quiet || !!face?.rows.some(row => row.id === face.active)
  const mark = current && !deeper || undefined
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
  return <div className="is-entry" data-work={!pinned && item.projectId ? item.id : undefined} data-pin={pinned ? item.id : undefined} data-current={current || undefined}>
    <div className="is-work" data-current={current || undefined}>
      {naming && !rail ? <div className="is-row" data-active><Icon size={17} strokeWidth={1.75} /><Naming label="作品名称" value={face?.title} done={renamed} /></div>
        : <a ref={link} className="is-row" href={item.id ? address(item.id, face?.room?.key) : location.href} data-active={mark} aria-current={current ? 'page' : undefined}
          title={rail ? title : undefined} aria-haspopup={rail && face && more ? 'menu' : undefined} draggable={false} onPointerDown={grab}
          onDoubleClick={() => rename && name(true)} onClick={event => {
            // In the narrow strip there are no dots, so the icon of the open work holds its list.
            if (rail && face && more) { event.preventDefault(); show(menu ? undefined : 'actions') }
            else if (!event.metaKey && !event.ctrlKey && !event.shiftKey) { opened?.(); if (!current) leave() }
          }}><Icon size={17} strokeWidth={1.75} /><span>{title}</span></a>}
      {more && !rail && !naming && <button type="button" ref={dots} className="is-dots" aria-label={'更多操作：' + title} title="更多操作" aria-haspopup="menu" aria-expanded={!!menu} onClick={() => menu ? close() : show('actions')}><Ellipsis size={16} /></button>}
      {menu && <Popover anchor={anchor} beside={rail} close={close} label={menu === 'move' ? '移到' : menu === 'sure' ? '删除' : '更多操作'}>
        {menu === 'sure' ? <><p role="status">公开链接会一起失效。</p><button type="button" role="menuitem" onClick={remove}><Trash2 size={15} strokeWidth={1.75} /><span>删除</span></button></>
          : menu === 'move' ? <><small>移到</small>{elsewhere.map(project => <button type="button" role="menuitem" key={project.id} onClick={() => { finish(); move(project.id) }}><span>{project.name}</span></button>)}</>
          : <>
            {rename && <button type="button" role="menuitem" onClick={() => { close(); if (rail) expand(); name(true) }}><Pencil size={15} strokeWidth={1.75} /><span>重命名</span></button>}
            {actions.map(action => { const Mark = did === action.label ? Check : action.icon; return <button type="button" role="menuitem" key={action.label} onClick={choose(action)}>
              <Mark size={15} strokeWidth={1.75} /><span aria-live="polite">{did === action.label ? action.done : action.label}</span></button> })}
            {elsewhere.length > 0 && <button type="button" role="menuitem" onClick={() => show('move')}><FolderInput size={15} strokeWidth={1.75} /><span>移到…</span></button>}
            {pin && <button type="button" role="menuitem" onClick={() => { finish(); pin.toggle() }}>{pin.on ? <PinOff size={15} strokeWidth={1.75} /> : <Pin size={15} strokeWidth={1.75} />}<span>{pin.on ? '取消置顶' : '置顶'}</span></button>}
            {steps && <StepItems steps={steps} take={step => { finish(); step(); focusSoon(dots) }} />}
            {discard && <div><button type="button" role="menuitem" onClick={() => published ? show('sure') : remove()}><Trash2 size={15} strokeWidth={1.75} /><span>删除</span></button></div>}
          </>}
      </Popover>}
    </div>
    {/* Saved is the normal state. The line appears when there is something else to know. */}
    {face?.status && <p className="is-status">{face.status}</p>}
    {!!face?.rows.length && <div className="is-tree">{face.rows.map(({ id, label, icon: Mark, note, alert, disabled }) => <button type="button" key={id} className="is-row" data-alert={alert || undefined}
      aria-label={label} title={rail ? label : undefined} aria-expanded={id === 'present' || id === 'source' ? undefined : id === face.active} data-active={!quiet && id === face.active || undefined} disabled={disabled}
      onClick={() => { leave(); latestFace()?.rows.find(row => row.id === id)?.run() }}><Mark size={17} strokeWidth={1.75} /><span>{label}</span>{note && <small>{note}</small>}{alert && <i />}</button>)}</div>}
  </div>
}

type ProjectProps = {
  project: Space['projects'][number]
  open: boolean
  fold: () => void
  editable: boolean
  /** Not known until the works have arrived. */
  count?: number
  only: boolean
  /** A dragged work is over it. */
  over: boolean
  make: (kind: Kind) => void
  rename: (name: string) => void
  remove: () => void
  steps?: Steps
  grab?: (event: Press<HTMLElement>) => void
  children: ReactNode
}

function Project({ project, open, fold, editable, count, only, over, make, rename, remove, steps, grab, children }: ProjectProps) {
  const [menu, show] = useState<'actions' | 'sure' | 'full'>()
  const [naming, name] = useState(false)
  const row = useRef<HTMLButtonElement>(null), dots = useRef<HTMLButtonElement>(null)
  const Icon = open ? FolderOpen : Folder
  return <div className="is-project" data-block={project.id} data-open={open || undefined} data-over={over || undefined}>
    <div className="is-folder">
      {naming ? <div className="is-row"><Icon size={18} trigger="none" /><Naming label="项目名称" value={project.name} done={(next, key) => { name(false); if (next && next !== project.name) rename(next); if (key) focusSoon(row) }} /></div>
        : <button type="button" ref={row} className="is-row" aria-expanded={open} onClick={fold} onPointerDown={grab}>
          <Icon size={18} trigger="none" /><span>{project.name}</span><ChevronRight className="is-turn" size={13} />{count !== undefined && <small aria-label={count + ' 件作品'}>{count}</small>}</button>}
      {editable && !naming && <>
        <button type="button" ref={dots} className="is-dots" aria-label={'项目「' + project.name + '」更多操作'} title="更多操作" aria-haspopup="menu" aria-expanded={!!menu} onClick={() => show(menu ? undefined : 'actions')}><Ellipsis size={16} /></button>
        <New className="is-dots" size={16} label={'在「' + project.name + '」里新建'} make={make} />
      </>}
      {menu && <Popover anchor={dots} close={() => show(undefined)} label="项目">
        {menu === 'full' ? <p role="status">{count ? '先移走或删除里面的 ' + count + ' 件作品。' : '空间里至少要留一个项目。'}</p>
          : menu === 'sure' ? <button type="button" role="menuitem" onClick={() => { show(undefined); remove() }}><Trash2 size={15} strokeWidth={1.75} /><span>确认删除</span></button>
          : <>
            <button type="button" role="menuitem" onClick={() => { show(undefined); name(true) }}><Pencil size={15} strokeWidth={1.75} /><span>重命名</span></button>
            {steps && <StepItems steps={steps} take={step => { show(undefined); step(); focusSoon(dots) }} />}
            <button type="button" role="menuitem" onClick={() => show(count || only ? 'full' : 'sure')}><Trash2 size={15} strokeWidth={1.75} /><span>删除</span></button>
          </>}
      </Popover>}
    </div>
    {open && <div className="is-works">{children}{count === 0 && <p className="is-none">还没有作品{editable && <New className="is-add" text="新建" label={'在「' + project.name + '」里新建'} make={make} />}</p>}</div>}
  </div>
}

/** What stands beside every work. It is drawn once and stays while works change. */
export function Sidebar({ side, id, panel: aside, open: openAside }: { side: ReturnType<typeof useSidebar>; /** The work on screen. */ id?: string; panel?: Aside; open: (panel: Aside) => void }) {
  const latest = useFace()
  // Until the new work has spoken, the old one has nothing to say about it.
  const face = latest && latest.room?.id === id ? latest : undefined
  const tree = useDirectory(id)
  const { info, space, list, here, project, notices, fold, change, move } = tree
  const ways = useWays()
  const unbound = !!info?.user.temporary && !!ways?.any
  const [Palette, closePalette] = usePalette()
  const [adding, add] = useState(false)
  const [making, tell] = useState<{ text: string; failed?: boolean }>()
  const [said, announce] = useState('')
  const [binned, openBin] = useState(false)
  // Which of a pinned work's two rows it was opened from.
  const [viaPin, pressPin] = useState<string>()
  useEffect(() => pressPin(old => old === id ? old : undefined), [id])
  const panel = useRef<HTMLElement>(null), body = useRef<HTMLDivElement>(null)
  const { narrow, toggle } = side, rail = !side.open, fresh = notices.filter(item => !item.seen).length
  // What went wrong belongs to the work it happened on.
  useEffect(() => tell(undefined), [id])
  // One person keeps one name, in the member list and on the page. The name often arrives before the work does.
  useEffect(() => { if (info) latestFace()?.known?.(info.user.name) }, [info?.user.name, !!face?.known])
  useEffect(() => { if (face?.title) change(face.room?.id ?? '', { title: face.title, kind: face.kind }) }, [face?.title, face?.kind])
  useEffect(() => { if (id && face?.title) visited({ id, title: face.title, kind: face.kind }) }, [id, face?.title, face?.kind])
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

  const inside = (project: string) => list?.rooms.filter(room => room.projectId === project) ?? []
  function reorder(room: RoomSummary, project: string, before?: string | null) {
    const others = inside(project).filter(other => other.id !== room.id)
    const at = before === undefined ? 0 : before === null ? others.length : others.findIndex(other => other.id === before)
    announce(`「${room.title || '未命名'}」移到第 ${at + 1} 个，共 ${others.length + 1} 个`)
    void move(room.id, project, before)
  }
  function reorderProject(id: string, before: string | null) {
    const others = space!.projects.filter(item => item.id !== id), at = before === null ? others.length : others.findIndex(item => item.id === before)
    announce(`项目「${space!.projects.find(item => item.id === id)?.name}」移到第 ${at + 1} 个，共 ${others.length + 1} 个`)
    void tree.orderProject(id, before)
  }
  /** One step up or down, as the name of what it then stands before. */
  function steps<T extends { id: string }>(items: T[], id: string, to: (before: string | null) => void): Steps {
    const at = items.findIndex(item => item.id === id)
    return { up: at > 0 ? () => to(items[at - 1].id) : undefined, down: at >= 0 && at < items.length - 1 ? () => to(items[at + 2]?.id ?? null) : undefined }
  }
  const pins = tree.pinned
  function reorderPin(room: RoomSummary, before: string | null) {
    const others = pins.filter(other => other.id !== room.id), at = before === null ? others.length : others.findIndex(other => other.id === before)
    announce(`「${room.title || '未命名'}」移到第 ${at + 1} 个，共 ${others.length + 1} 个`)
    void tree.pin(room.id, before)
  }
  async function discard(room: RoomSummary) {
    const current = room.id === id
    // What is still being written goes in first, so that restoring brings it back.
    if (current && await leaveWork() === 'stuck') return tell({ text: '还有改动没有存上，先不删除。', failed: true })
    const next = inside(room.projectId).filter(other => other.id !== room.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    const done = await tree.remove(room.id, current ? () => go(next ? '/room/' + next.id : '/new') : undefined)
    if (done) offerUndo(room.id, room.title || '未命名', async () => { await restore(room.id); if (current) void go('/room/' + room.id) })
  }
  const drag = useDrag(body, (item, at) => {
    if (item.kind === 'project') return reorderProject(item.id, at.before ?? null)
    if (item.kind === 'pin') {
      const room = pins.find(other => other.id === item.id)
      return room && reorderPin(room, at.before ?? null)
    }
    const room = list?.rooms.find(other => other.id === item.id)
    if (room) reorder(room, at.project!, at.before)
  }, project => fold(project, true))
  const aim = drag.held?.aim
  const listed = useCallback((node: HTMLDivElement | null) => { body.current = node; return drag.surface(node) }, [drag.surface])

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
  const addProject = () => { if (rail) toggle(true); add(true) }
  const more = { project: canEdit(space) ? addProject : undefined, templates: face?.create ? () => { leave(); latestFace()?.create?.() } : undefined }

  // Drawn whether or not the list is, so ⌘K works over a closed drawer too.
  const palette = Palette && <Palette key="palette" works={list?.rooms} current={id} leave={leave} close={closePalette} commands={commands({ face, make: kind => void make(kind), leave,
    move: here && canEdit(space) ? { elsewhere: space!.projects.filter(other => other.id !== here.projectId), to: to => { leave(); void move(here.id, to) } } : undefined,
    pin: here && { on: !!here.pin, toggle: () => void (here.pin ? tree.unpin(here.id) : tree.pin(here.id)) },
    addProject: more.project, open: info ? name => run(() => openAside(name))() : undefined, settings: info ? run(() => latestFace()?.settings()) : undefined,
    // The list shows the space chosen, so it opens to show it.
    spaces: info ? { others: info.workspaces.filter(other => other.id !== space?.id), pick: to => { toggle(true); void tree.pick(to) } } : undefined,
    trash: canEdit(space) ? run(() => openBin(true)) : undefined })} />
  const bin = binned && space && <Trash key="bin" workspace={space.id} close={() => openBin(false)} />
  if (narrow && !side.open) return <>{palette}{bin}</>
  const panelRow = (name: Aside, label: string, Icon: LucideIcon, note?: string) => <button type="button" className="is-row" data-alert={!!note || undefined} aria-label={label} title={rail ? label : undefined}
    aria-description={note ? note + ' 条未读' : undefined} aria-haspopup="dialog" data-active={name === aside || undefined} onClick={run(() => openAside(name))}>
    <Icon size={17} strokeWidth={1.75} /><span>{label}</span>{note && <small>{note}</small>}{note && <i />}</button>
  const writable = canEdit(space)
  const expand = () => toggle(true)
  // Only one of the two rows of a pinned work is marked and holds its views.
  const fromPin = viaPin === id && pins.some(item => item.id === id)
  const work = (item: RoomSummary, pinned = false) => {
    const current = item.id === id && pinned === fromPin, kind = pinned ? 'pin' : 'work'
    return <Work key={item.id} item={item} pinned={pinned} current={current} quiet={!!aside} face={current ? face : undefined} rail={rail} expand={expand} leave={leave}
      opened={() => pressPin(pinned ? item.id : undefined)}
      elsewhere={writable ? space!.projects.filter(other => other.id !== item.projectId) : []} move={to => void move(item.id, to)}
      pin={{ on: !!item.pin, toggle: () => void (item.pin ? tree.unpin(item.id) : tree.pin(item.id)) }}
      discard={writable ? () => void discard(item) : undefined} published={item.publishedRevision != null || item.id === id && !!face?.published}
      steps={rail ? undefined : pinned ? steps(pins, item.id, before => reorderPin(item, before)) : writable ? steps(inside(item.projectId), item.id, before => reorder(item, item.projectId, before)) : undefined}
      grab={!rail && (pinned || writable) ? event => drag.grab(event, { kind, id: item.id, label: item.title || '未命名' }) : undefined} />
  }
  // A work with no place in the list stands above it: a local draft, someone else's link, or another space than the one chosen.
  const alone = face && face.title && !here && (info === null || !!list && list.read === id)
  const header = <header>
    {side.open ? <>{info ? <Spaces info={info} space={space} pick={tree.pick} addSpace={tree.addSpace} deleted={canEdit(space) ? () => openBin(true) : undefined} />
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
      <span className="is-heard" role="status">{said}</span>
      {header}
      {info === undefined && <SideRows rail={rail} />}
      {info && <button type="button" className="is-find" aria-label="搜索" title={rail ? '搜索 · ' + shortcut : undefined} aria-keyshortcuts="Meta+K Control+K" aria-haspopup="dialog" onClick={openPalette}>
        <Search size={16} strokeWidth={1.75} /><span>搜索</span><kbd>{shortcut}</kbd></button>}
      {rail && <New className="is-row" size={17} beside label="新建" make={kind => void make(kind)} more={more} />}
      {(making || tree.error) && !rail && <p className="is-say" role={making?.failed || tree.error ? 'alert' : 'status'}>{making?.text ?? tree.error}</p>}
      <div className="is-body" ref={listed}>
        <>
          {info && <section>{panelRow('mentions', 'Inbox', Inbox, fresh ? String(fresh) : undefined)}</section>}
          {alone && <section><Work item={{ id: id ?? '', title: face.title, kind: face.kind }} current quiet={!!aside} face={face} elsewhere={[]} move={() => {}} rail={rail} expand={expand} leave={leave} /></section>}
          {pins.length > 0 && <section aria-label="置顶" data-pins><h2>置顶</h2><div className="is-works is-flat">{pins.map(room => work(room, true))}</div></section>}
          {space && <section aria-label="项目">
            <div className="is-head"><h2>项目</h2>{canEdit(space) && <button type="button" className="is-dots" aria-label="新建项目" title="新建项目" onClick={addProject}><Plus size={15} strokeWidth={1.75} /></button>}</div>
            {space.projects.map(item => {
              const open = tree.open[item.id] ?? space.projects.length === 1
              // In the narrow strip only the work on screen shows, whether its project is folded or not.
              return <Project key={item.id} project={item} open={open || rail && here?.projectId === item.id} fold={() => fold(item.id, !open)}
                editable={canEdit(space)} count={list && inside(item.id).length} only={space.projects.length === 1} over={aim?.into === item.id}
                make={kind => { fold(item.id, true); void make(kind, item.id) }}
                rename={name => void tree.renameProject(item.id, name)} remove={() => void tree.removeProject(item.id)}
                steps={canEdit(space) && space.projects.length > 1 ? steps(space.projects, item.id, before => reorderProject(item.id, before)) : undefined}
                grab={writable && !rail ? event => drag.grab(event, { kind: 'project', id: item.id, label: item.name }) : undefined}>
                {list ? inside(item.id).map(room => work(room)) : null}
              </Project>
            })}
            {adding && <div className="is-row"><FolderPlus size={15} /><Naming label="项目名称" done={name => { add(false); if (name) void tree.addProject(name) }} /></div>}
          </section>}
        </>
      </div>
      {info && <footer>
        {panelRow('connections', '连接器', Plug)}
        {panelRow('agents', '连接 AI 助手', Bot)}
        <button type="button" className="is-me" aria-label={'设置，你是 ' + info.user.name + (unbound ? '，未绑定邮箱' : '')} title={unbound ? '未绑定邮箱' : side.open ? undefined : '设置'} aria-haspopup="dialog" onClick={run(() => latestFace()?.settings())}>
          <b aria-hidden="true" style={{ background: tint(info.user.name) }}>{Array.from(info.user.name)[0]}</b><span>{info.user.name}</span>{unbound && <small>未绑定</small>}<Settings2 size={16} strokeWidth={1.75} /></button>
      </footer>}
    </aside>
    {palette}
    {drag.held && <div ref={drag.ghost} className="if-ui is-ghost" aria-hidden="true">{drag.held.item.label}</div>}
    {aim?.line && <div className="is-insert" aria-hidden="true" style={aim.line} />}
    {bin}
  </>
}

export function Mentions({ room }: { room?: string }) {
  const [items, show] = useState<Notice[]>()
  useEffect(() => { void api<{ mentions: Notice[] }>('mentions').then(result => show(result.mentions), () => show([])) }, [])
  if (!items) return <Rows label="正在读取" />
  if (!items.length) return <p role="status">有人在文档或评论里 @ 你时，会出现在这里。</p>
  return <div className="is-notices">{items.map(item => <a key={item.room} href={'/room/' + item.room} aria-current={item.room === room ? 'page' : undefined} data-fresh={!item.seen || undefined}>
    <strong>{item.author} 在《{item.title}》提到你</strong><span>{item.excerpt}</span><small>{when(new Date(item.created * 1000).toISOString())}</small></a>)}</div>
}
