import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {capabilities,type Project} from '../../src/domain'
import { Surface } from './Surface'
import { ReaderTools, WorkTools } from '../WorkspaceTools'
import AccountHost from '../login/Host'
import { loadPublished, messageFor, useSession } from '../session'

const Studio = lazy(() => import('../Studio'))
const Start = lazy(() => import('./Start'))
const LoginPage = lazy(() => import('../login/Page'))
const Join = lazy(() => import('../Join'))
const AgentApproval = lazy(() => import('../WorkspaceApproval'))
const ReaderConnections = lazy(() => import('../ConnectionReader'))
const CopyPublished = lazy(() => import('./NewWork').then(m => ({ default: m.CopyPublished })))

function Status({ error }: { error?: string }) {
  return (
    <main className="if-ui" style={{ textAlign: 'center', padding: '20vh 24px' }}>
      <img src="/inkflow.svg" width="32" height="32" alt="" />
      <p role="status" style={{ margin: '14px 0 18px' }}>{error || '正在读取作品…'}</p>
      {error && <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10 }}>
        <button className="if-secondary" onClick={() => location.reload()}>重试</button>
        <a className="if-quiet" href="/">返回首页</a>
      </div>}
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
    document.title = workspace.draft.title + ' · inkFlow'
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

createRoot(document.getElementById('root')!).render(<>
  {location.pathname === '/' && location.hash.startsWith('#agent=') ? (
    <Suspense fallback={<Status />}><AgentApproval /></Suspense>
  ) : location.pathname === '/' && /^#(join|transfer|invite)=/.test(location.hash) ? (
    <Suspense fallback={<Status />}><Join /></Suspense>
  ) : location.pathname === '/' && location.hash.startsWith('#account=') ? (
    <Suspense fallback={null}><LoginPage /></Suspense>
  ) : location.pathname === '/new' ? (
    // The sample is there to play with. A server that limits creation sends its permit to the same editor.
    /[?&]sample\b/.test(location.search) || location.hash.startsWith('#start=') ? <Editor /> : <Suspense fallback={null}><Start /></Suspense>
  ) : route?.[1] === 'p' ? (
    <Published id={route[2]} />
  ) : route?.[1] === 'room' ? (
    <Editor id={route[2]} />
  ) : (
    <Status error="找不到该页面，请检查链接。" />
  )}
  <AccountHost />
</>)
