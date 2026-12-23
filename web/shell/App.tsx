import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Copy } from 'lucide-react'
import {capabilities,type Project} from '../../src/domain'
import { Surface } from './Surface'
import { ReaderTools } from '../WorkspaceTools'
import AccountHost from '../login/Host'
import { loadPublished, messageFor } from '../session'
import { routeOf } from './router'
import Shell, { reopen } from './Shell'
import { knownLook, Outline, Rows } from './Wait'

const LoginPage = lazy(() => import('../login/Page'))
const Join = lazy(() => import('../Join'))
const AgentApproval = lazy(() => import('../WorkspaceApproval'))
const ReaderConnections = lazy(() => import('../ConnectionReader'))
const CopyPublished = lazy(() => import('./NewWork').then(m => ({ default: m.CopyPublished })))

function Status({ error }: { error: string }) {
  return (
    <main className="if-ui" style={{ textAlign: 'center', padding: '20vh 24px' }}>
      <img src="/inkflow.svg" width="32" height="32" alt="" />
      <p role="status" style={{ margin: '14px 0 18px' }}>{error}</p>
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10 }}>
        <button className="if-secondary" onClick={() => location.reload()}>重试</button>
        <a className="if-quiet" href="/">返回首页</a>
      </div>
    </main>
  )
}

/** In place of a small window that asks one thing. */
const Card = () => <main style={{ display: 'grid', placeItems: 'center', height: '100dvh', padding: 20, boxSizing: 'border-box', background: '#f3f4f5' }}>
  <div style={{ width: 'min(100%,370px)', padding: 30, boxSizing: 'border-box', borderRadius: 22, background: '#fff', color: '#1a1b1e' }}><Rows label="正在打开" shape="lines" count={5} /></div>
</main>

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
    <main style={{ position: 'relative', height: '100dvh' }}>
      <ReaderTools id={id} />
      <Surface project={project} publishedId={id} readOnly
        actions={<button type="button" className="ink-collaborate" onClick={() => copy(true)}><Copy size={14} strokeWidth={1.75} /><span>复制并编辑</span></button>} />
      {copying && <Suspense fallback={null}>
        <CopyPublished project={project} close={() => copy(false)} />
      </Suspense>}
      {capabilities(project).connections.length>0&&<Suspense fallback={null}>
        <ReaderConnections id={id} project={project} />
      </Suspense>}
    </main>
  ) : error ? <Status error={error} />
    : <main style={{ position: 'relative', height: '100dvh' }}><Outline look={knownLook(id)} open /></main>
}

/** Without this, one missing file would take the whole page away. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { reopen() }
  render() { return this.state.failed ? <Status error="页面没有完整打开。请检查网络后重试。" /> : this.props.children }
}

const route = /^\/p\/([a-zA-Z0-9_-]+)\/?$/.exec(location.pathname)
const here = routeOf(new URL(location.href))

createRoot(document.getElementById('root')!).render(<Guard>
  {location.pathname === '/' && location.hash.startsWith('#agent=') ? (
    <Suspense fallback={<Card />}><AgentApproval /></Suspense>
  ) : location.pathname === '/' && /^#(join|transfer|invite)=/.test(location.hash) ? (
    <Suspense fallback={<Card />}><Join /></Suspense>
  ) : location.pathname === '/' && location.hash.startsWith('#account=') ? (
    <Suspense fallback={null}><LoginPage /></Suspense>
  ) : route ? (
    <Published id={route[1]} />
  ) : here ? (
    <Shell />
  ) : (
    <Status error="找不到该页面，请检查链接。" />
  )}
  <AccountHost />
</Guard>)
