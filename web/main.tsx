import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {capabilities,type Project} from '../src/domain'
import { Surface } from './shell/Surface'
import { ReaderTools, WorkTools } from './WorkspaceTools'
import { loadPublished, messageFor, useSession } from './session'
import '@fontsource-variable/hanken-grotesk/wght.css'
import './style.css'

const Studio = lazy(() => import('./Studio'))
const Join = lazy(() => import('./Join'))
const AgentApproval = lazy(() => import('./WorkspaceApproval'))
const ReaderConnections = lazy(() => import('./ConnectionReader'))
const CopyPublished = lazy(() => import('./shell/NewWork').then(m => ({ default: m.CopyPublished })))

function Status({ error }: { error?: string }) {
  return (
    <main style={{ font: '15px system-ui', textAlign: 'center', padding: '20vh 24px', color: '#1a1b1e' }}>
      <img src="/inkflow.svg" width="32" height="32" alt="" />
      <p role="status">{error || '正在读取作品…'}</p>
      {error && <><button onClick={() => location.reload()}>重试</button>　<a href="/">打开示例作品</a></>}
    </main>
  )
}

function Published({ id }: { id: string }) {
  const [project, setProject] = useState<Project>()
  const [error, setError] = useState('')
  const [copying, copy] = useState(false)
  useEffect(() => {
    loadPublished(id)
      .then((project) => {
        document.title = project.title
        setProject(project)
      })
      .catch((error) => setError(messageFor(error)))
  }, [id])
  return project ? (
    <main style={{ height: '100dvh' }}>
      <ReaderTools id={id} />
      <Surface project={project} publishedId={id} readOnly
        actions={<button type="button" className="ink-collaborate" onClick={() => copy(true)}>复制并编辑</button>} />
      {copying && <Suspense fallback={<div role="status">正在打开…</div>}>
        <CopyPublished project={project} close={() => copy(false)} />
      </Suspense>}
      {capabilities(project).connections.length>0&&<Suspense fallback={null}>
        <ReaderConnections id={id} project={project} />
      </Suspense>}
    </main>
  ) : (
    <Status error={error} />
  )
}

function Editor({ id }: { id?: string }) {
  const workspace = useSession(id)
  useEffect(() => {
    document.title = workspace.draft.title + ' · Inkflow 墨流'
  }, [workspace.draft.title])
  return id && !workspace.revision ? (
    <Status error={workspace.error} />
  ) : (
    <Suspense fallback={<Status />}>
      {workspace.room && workspace.revision > 0 && <WorkTools room={workspace.room} access={workspace.access} />}
      <Studio {...workspace} />
    </Suspense>
  )
}

const route = /^\/(p|room)\/([a-zA-Z0-9_-]+)\/?$/.exec(location.pathname)
// An invitation for the same work changes only the fragment. Reload the session
// so neither an old permission nor an old collaboration socket survives.
window.addEventListener('hashchange', event => {
  const before = new URLSearchParams(new URL(event.oldURL).hash.slice(1))
  const after = new URLSearchParams(new URL(event.newURL).hash.slice(1))
  if ((location.pathname.startsWith('/room/') && before.get('edit') !== after.get('edit')) ||
      (location.pathname === '/' && (after.has('join') || after.has('transfer') || after.has('agent')))) location.reload()
})

createRoot(document.getElementById('root')!).render(
  location.pathname === '/' && location.hash.startsWith('#agent=') ? (
    <Suspense fallback={<Status />}><AgentApproval /></Suspense>
  ) : location.pathname === '/' && /^#(join|transfer)=/.test(location.hash) ? (
    <Suspense fallback={<Status />}><Join /></Suspense>
  ) : location.pathname === '/' ? (
    <Editor />
  ) : route?.[1] === 'p' ? (
    <Published id={route[2]} />
  ) : route?.[1] === 'room' ? (
    <Editor id={route[2]} />
  ) : (
    <Status error="找不到该页面，请检查链接。" />
  ),
)
