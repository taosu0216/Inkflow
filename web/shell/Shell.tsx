import { deletedWork } from '../../src/errors'
import { Component, lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as Press, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Menu, X } from 'lucide-react'
import { openRoom, useSession, type Opened } from '../session'
import { WorkTools } from '../WorkspaceTools'
import { latestFace, report, SideContext, useFace, usePresenting, type Face } from './face'
import { holdWork, leaveWork, workClean } from './leaving'
import { preloadable } from './preload'
import { routeOf, takeOver, type Route } from './router'
import { Mentions, Sidebar, useSidebar, type Aside } from './Sidebar'
import { Sheet } from './Sheet'
import { prepare } from './Surface'
import { Undo } from './trash'
import { knownLook, Outline, Rows } from './Wait'

const Studio = preloadable(() => import('../Studio'))
const Start = preloadable(() => import('./Start'))
const Settings = lazy(() => import('./Settings'))
const WorkspacePanel = lazy(() => import('../WorkspacePanel'))

/** `mount` changes when another work takes the screen, and only then. */
type Page = Route & { mount: number; opened?: Opened }
type Held = keyof typeof reasons
const reasons = {
  stuck: '还有改动没有存上，先留在这里。',
  stale: '页面更新了，但那件作品没能打开。请刷新页面再试。',
  offline: '连接中断，现在打不开别的作品。',
}

/** The code and the content the next address needs, fetched while the old work still shows. */
async function ahead({ kind, id, key }: Route) {
  if (kind === 'start') return void await Start.fetch()
  const [, opened] = await Promise.all([Studio.fetch(), id ? openRoom({ id, key }) : undefined])
  if (opened) await prepare(opened.snapshot.draft)
  return opened
}

// A page built before the last release asks for files that are gone. Loading the address anew brings the current ones.
let missingCode = false
addEventListener('vite:preloadError', () => { missingCode = true })
const jumped = 'inkflow.jumped'
/** Once per address, so that a file which stays missing does not reload the page for ever. */
function jump(address: string) {
  try {
    if (sessionStorage.getItem(jumped) === address) return false
    sessionStorage.setItem(jumped, address)
  } catch { return false }
  if (address === location.href) location.reload()
  else location.assign(address)
  return true
}

/** Opens the page anew when part of its code never came. False when that was tried already. */
export const reopen = () => missingCode && jump(location.href)

function useMoving() {
  const [page, draw] = useState<Page>(() => ({ ...routeOf(new URL(location.href))!, mount: 0 }))
  const [going, wait] = useState(false)
  const [held, hold] = useState<Held>()
  const now = useRef(page)

  useEffect(() => {
    // Each entry of the history is numbered, to step back to the one on screen when a work cannot be left.
    let at: number = history.state?.ink ?? 0, asked = 0
    history.replaceState({ ...history.state, ink: at }, '')

    async function show(url: URL, popped?: number) {
      const next = routeOf(url)!, mine = ++asked
      if (next.kind === now.current.kind && next.id === now.current.id) {
        if (popped !== undefined && history.state) at = popped
        wait(false)
        return
      }
      hold(undefined)
      // One overtaken by a quicker one must not start the line again.
      const slow = setTimeout(() => { if (mine === asked) wait(true) }, 200)
      try {
        let stale = false
        const [opened, first] = await Promise.all([ahead(next).catch(() => { stale = true; return undefined }), leaveWork()])
        let left = first
        // What was typed while the next work was on its way is written too.
        while (mine === asked && left === 'written' && !workClean()) left = await leaveWork()
        // Someone asked for another work meanwhile. Theirs is the one to open.
        if (mine !== asked) return
        if (left === 'page') return location.assign(url)
        const failed: Held | undefined = left === 'stuck' ? 'stuck' : !stale ? undefined : !navigator.onLine ? 'offline' : jump(url.href) ? undefined : 'stale'
        if (failed) {
          if (popped !== undefined && popped !== at) history.go(at - popped)
          hold(failed)
          return
        }
        if (stale) return
        if (popped === undefined) history.pushState({ ink: ++at }, '', url)
        else at = popped
        sessionStorage.removeItem(jumped)
        if (next.kind === 'start') document.title = 'inkFlow'
        // At once, so that no key lands in a work already checked and about to go.
        flushSync(() => draw(now.current = { ...next, mount: now.current.mount + 1, opened }))
      } finally {
        clearTimeout(slow)
        if (mine === asked) wait(false)
      }
    }

    const pop = () => { const url = new URL(location.href); if (routeOf(url)) void show(url, history.state?.ink ?? 0) }
    // A plain press on a link to a work opens it here. A new tab or window still gets an ordinary link.
    const press = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element).closest?.('a[href]')
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download') || link.target && link.target !== '_self' && !link.hasAttribute('data-here')) return
      const url = new URL(link.href)
      // A part of the page on screen is the browser's business.
      if (url.origin !== location.origin || !routeOf(url) || url.pathname === location.pathname && url.hash) return
      event.preventDefault()
      void show(url)
    }
    addEventListener('popstate', pop)
    document.addEventListener('click', press)
    const release = takeOver({ show, moved: url => draw(now.current = { ...now.current, ...routeOf(url)! }) })
    return () => {
      removeEventListener('popstate', pop)
      document.removeEventListener('click', press)
      release()
    }
  }, [])

  return { page, going, held, dismiss: () => hold(undefined) }
}

const asides: Record<Aside, string> = { mentions: 'Inbox', connections: '连接器', agents: '连接 AI 助手' }

/** A panel about the space rather than about one work. It stays as it is while works change behind it. */
function Space({ name, close }: { name: Aside; close: () => void }) {
  const face = useFace(), work = face?.work
  // A press on a link to a work goes there, so the panel gets out of the way.
  const press = (event: Press) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && (event.target as Element).closest('a[href^="/room/"]')) close() }
  return <div className="if-ui" onClick={press}>
    <Sheet center title={asides[name]} close={close}>
      <Suspense fallback={<Rows label="正在打开" />}>{name === 'mentions' ? <Mentions room={face?.room?.id} />
        : <WorkspacePanel key={name} tab={name} room={work?.room} project={work?.project ?? { title: '', kind: 'html', files: {} }}
          change={project => latestFace()?.work?.change(project)} close={close} />}</Suspense>
    </Sheet>
  </div>
}

/** The list stays. The work beside it comes and goes. */
export default function Shell() {
  const { page, going, held, dismiss } = useMoving()
  const side = useSidebar()
  const [aside, show] = useState<Aside>()
  const presenting = usePresenting() && page.kind === 'work'
  const progress = going && <div className="if-going" role="status" aria-label="正在打开" />
  if (page.kind === 'start') return <>{progress}<Opening key={page.mount}><Suspense fallback={<main style={{ position: 'relative', height: '100dvh' }}><Outline look="start" /></main>}><Start /></Suspense></Opening><Undo /></>
  return <SideContext.Provider value={side}>
    <div className="if-stage" data-presenting={presenting || undefined} style={{ '--side': (presenting ? 0 : side.width) + 'px' } as CSSProperties}>
      <Sidebar side={side} id={page.id} panel={aside} open={show} />
      <Editor key={page.mount} page={page} />
      {aside && <Space name={aside} close={() => show(undefined)} />}
      {progress}
      <Undo />
      {held && <div className="if-ui if-alert is-held" role="alert">{reasons[held]}
        <button type="button" className="if-icon" aria-label="知道了" onClick={dismiss}><X size={15} /></button></div>}
    </div>
  </SideContext.Provider>
}

function Editor({ page }: { page: Page }) {
  const workspace = useSession(page.id, { key: page.key, opened: page.opened })
  const latest = useRef(workspace)
  latest.current = workspace
  const unread = !!page.id && !workspace.revision
  useLayoutEffect(() => holdWork({ leave: () => latest.current.leave(), clean: () => latest.current.clean() }), [])
  useEffect(() => {
    document.title = unread ? 'inkFlow' : workspace.draft.title + ' · inkFlow'
  }, [workspace.draft.title, unread])
  if (unread) return <Missing id={page.id} error={workspace.error} />
  // Inside the session, so that a piece of code that fails to arrive never takes unsaved words with it.
  return <Opening>
    <Suspense fallback={<Missing id={page.id} />}>
      {workspace.room && workspace.revision > 0 && <WorkTools room={workspace.room} access={workspace.access} />}
      <Studio {...workspace} />
    </Suspense>
  </Opening>
}

class Opening extends Component<{ children: ReactNode }, { failed?: boolean }> {
  state: { failed?: boolean } = {}
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { reopen() }
  render() {
    return this.state.failed ? <Missing error="没能打开这件作品。请稍后刷新页面再试。" /> : this.props.children
  }
}

/** Beside the list while there is no work to show: still reading, or why not. */
function Missing({ id, error }: { id?: string; error?: string }) {
  const side = useContext(SideContext)
  const [settings, arrange] = useState(false)
  const face: Face = { room: id ? { id, key: '' } : undefined, title: '', kind: 'document', unread: true, rows: [], actions: [], settings: () => arrange(true) }
  // Outside the editor there is no list to tell.
  useLayoutEffect(() => { if (side) report(face) })
  return <>
    <main className="if-ui if-main if-missing" inert={side?.narrow && side.open}>
      {!error && <Outline look={knownLook(id)} bar />}
      {side?.narrow && <button type="button" className="if-open" aria-label="展开 inkFlow 菜单" aria-expanded={side.open} onClick={() => side.toggle(true)}><Menu size={19} strokeWidth={1.75} /></button>}
      {error && <p role="status">{error}</p>}
      {error && <div>
        {error !== deletedWork && <button type="button" className="if-secondary" onClick={() => location.reload()}>重试</button>}
        <a className="if-quiet" href="/">返回首页</a>
      </div>}
    </main>
    {settings && <Suspense fallback={null}><Settings part="account" roomId={id} close={() => arrange(false)} /></Suspense>}
  </>
}
