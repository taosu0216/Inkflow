import { Rows } from './shell/Wait'
import { useEffect, useState } from 'react'
import { RequestError } from '../src/errors'
import { BindHint } from './login/Entry'
import { workspaceApi, type WorkspaceInfo } from './workspace-api'
import './workspace.css'
import { Pick } from './shell/Pick'

type Request = { code: string; name: string; site: string | null }

/** The owner compares the code, picks one space, then approves or refuses an agent's sign-in. */
export default function AgentApproval() {
  const [code] = useState(() => {
    const value = new URLSearchParams(location.hash.slice(1)).get('agent') ?? ''
    history.replaceState(null, '', '/')
    return value
  })
  const [info, setInfo] = useState<WorkspaceInfo>()
  const [request, setRequest] = useState<Request>()
  const [space, setSpace] = useState('')
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | 'approved' | 'refused' | 'expired' | 'failed'>('loading')
  const load = async () => {
    setState('loading')
    try {
      const account = await workspaceApi<WorkspaceInfo>('session', 'POST', {})
      const editable = account.workspaces.filter(item => item.role === 'owner' || item.role === 'edit')
      const current = editable.find(item => item.projects.some(project => project.id === account.activeProject)) ?? editable[0]
      setRequest(await workspaceApi<Request>('agent-login?code=' + encodeURIComponent(code)))
      setInfo({ ...account, workspaces: editable })
      setSpace(current?.id ?? '')
      setState('ready')
    } catch (error) {
      setState(error instanceof RequestError && [400, 404].includes(error.status) ? 'expired' : 'failed')
    }
  }
  useEffect(() => { void load() }, [])
  const decide = async (choice: 'approve' | 'refuse') => {
    setState('busy')
    try {
      const { redirect } = await workspaceApi<{ redirect: string | null }>('agent-login/' + choice, 'POST', { code, workspace: space })
      setState(choice === 'approve' ? 'approved' : 'refused')
      if (redirect) location.assign(redirect)
    } catch (error) {
      setState(error instanceof RequestError && error.status === 404 ? 'expired' : 'failed')
    }
  }
  const title = { approved: '已批准', refused: '已拒绝', expired: '这次登录已失效', failed: '暂时无法确认' }[state as 'approved'] ?? '允许助手使用 inkFlow？'
  return <main className="ink-join if-ui">
    <section className="ink-space">
      <img alt="inkFlow" src="/inkflow.svg" width="36" height="36" />
      <h1>{title}</h1>
      {state === 'loading' && <Rows label="正在读取" shape="lines" count={4} />}
      {/* The code is gone from the address by now, so binding has to bring it back. */}
      {info?.user.temporary && (state === 'ready' || state === 'approved') && <BindHint next={state === 'ready' ? '/#agent=' + code : '/new?open=workspace'} />}
      {request && (state === 'ready' || state === 'busy') && <>
        <div className="ink-approval">
          <strong>{request.name}</strong>
          {request.site ? <small>批准后返回 {request.site}</small> : <>
            <output aria-label="短码">{request.code}</output>
            <small>请核对短码和助手给出的一致</small>
          </>}
        </div>
        <p>它能读取和修改这个空间的作品，回复评论，也能发布作品。30 天后失效，可以随时在左侧栏的「连接 AI 助手」里撤销。</p>
        {info!.workspaces.length > 1 ? <Pick label="允许使用的空间" value={space} change={setSpace}
          choices={info!.workspaces.map(item => ({ value: item.id, label: item.name }))} /> : <p>空间：{info!.workspaces[0]?.name ?? '没有可编辑的空间'}</p>}
        <p>如果不是你刚刚发起的，请拒绝。</p>
        <div className="ink-line">
          <button disabled={state === 'busy'} onClick={() => decide('refuse')}>拒绝</button>
          <button className="ink-accent" disabled={state === 'busy' || !space} onClick={() => decide('approve')}>批准</button>
        </div>
      </>}
      {state === 'approved' && <p role="status">{request?.site ? '正在返回助手。没有自动返回时，请切换到助手的窗口。' : '请回到助手，告诉它已经批准。'}</p>}
      {state === 'refused' && <p role="status">助手没有得到任何权限。</p>}
      {state === 'expired' && <p role="alert">短码 10 分钟内有效，只能用一次。请让助手重新登录。</p>}
      {state === 'failed' && <><p role="alert">请检查网络后重试。</p><button className="ink-accent" onClick={() => void load()}>重试</button></>}
      <a href="/">打开 inkFlow</a>
    </section>
  </main>
}
