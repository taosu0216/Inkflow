import { Rows } from './shell/Wait'
import { useEffect, useState } from 'react'
import { RequestError } from '../src/errors'
import { openAccount, reason, useWays } from './login/open'
import { roleName, workspaceApi, type WorkspaceInfo } from './workspace-api'
import './workspace.css'

type Invited = { mine: boolean; space?: string; inviter?: string; role?: keyof typeof roleName }

/** An invitation sent by email. Only someone signed in with that address may see or accept it. */
function EmailInvitation({ id }: { id: string }) {
  const ways = useWays()
  const [found, set] = useState<Invited | 'gone' | 'unreachable'>()
  const [email, setEmail] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const next = '/#invite=' + id
  useEffect(() => {
    void workspaceApi<WorkspaceInfo>('session').then(info => setEmail(info.user.email), () => {})
    workspaceApi<Invited>('invitations/' + id).then(set, failure => set(failure instanceof RequestError && failure.status === 404 ? 'gone' : 'unreachable'))
  }, [id])
  const accept = () => {
    setBusy(true)
    setError('')
    workspaceApi('invitations/' + id, 'POST', {}).then(() => location.replace('/new?open=workspace'), failure => { setError(reason(failure)); setBusy(false) })
  }
  return <>
    <h1>加入团队空间</h1>
    {!found && <Rows label="正在读取邀请" shape="lines" count={2} />}
    {found === 'gone' && <p role="alert">这份邀请已经失效、收回或用过了。请让对方重新邀请。</p>}
    {found === 'unreachable' && <p role="alert">暂时读不到邀请。请检查网络后刷新。</p>}
    {typeof found === 'object' && (found.mine ? <>
      <p>{found.inviter} 邀请你加入「{found.space}」，权限是{found.role && roleName[found.role]}。</p>
      <button className="ink-accent" disabled={busy} onClick={accept}>接受邀请</button>
    </> : <>
      <p>{email ? '你现在登录的是 ' + email + '，这份邀请发给了另一个邮箱。' : '请用收到邀请的那个邮箱登录，再接受邀请。'}</p>
      {ways?.any && <button className="ink-accent" onClick={() => openAccount({ view: 'login', next })}>{email ? '换一个邮箱登录' : '用邮箱登录'}</button>}
      {ways && !ways.any && <p role="alert">这个站点现在不能用邮箱登录，请让对方发邀请链接。</p>}
    </>)}
    {error && <p role="alert">{error}</p>}
  </>
}

/** A link that works once: into a team space, or into one's own account on another device. */
function OneTimeLink({ transfer, code }: { transfer: boolean; code: string | null }) {
  const [busy,setBusy]=useState(false)
  const [failure,setFailure]=useState<'invalid'|'temporary'>()
  const submit=async()=>{
    setBusy(true)
    setFailure(undefined)
    let redeeming=false
    try {
      if(!transfer) await workspaceApi('session','POST',{})
      redeeming=true
      await workspaceApi('session/'+(transfer?'transfer':'join'),'POST',{code})
      // The front page says nothing about teams. The panel shows what the visitor can now open.
      location.replace('/new?open=workspace')
    } catch(error) {
      // Only a rejection of the one-time code says anything about the link.
      const invalid=redeeming && error instanceof RequestError && (error.status===400 || error.status===403)
      setFailure(invalid?'invalid':'temporary')
      setBusy(false)
    }
  }
  return <>
    <h1>{transfer?'在此设备登录':'加入团队空间'}</h1>
    <p>{transfer?'登录会切换当前账户。请确认这是自己生成的链接。':'加入后会列出团队共享的作品。'}</p>
    {failure==='invalid' ? <p role="alert">这条链接已失效或已使用，请重新生成。</p> : <>
      {failure==='temporary' && <p role="alert">暂时无法确认结果。请检查网络后重试，或返回首页查看{transfer?'当前账户':'团队空间'}。</p>}
      <button className="ink-accent" disabled={busy} onClick={submit}>{failure?'重试':transfer?'切换账户':'接受邀请'}</button>
    </>}
  </>
}

export default function Join(){
  const [intent]=useState(()=>{
    const params=new URLSearchParams(location.hash.slice(1))
    const transfer=params.has('transfer')
    const code=params.get(transfer?'transfer':'join')
    const invite=params.get('invite')
    history.replaceState(null,'','/')
    return {transfer,code,invite:invite&&/^[\w-]{36}$/.test(invite)?invite:null}
  })
  return <main className="ink-join if-ui">
    <section className="ink-space">
      <img alt="inkFlow" src="/inkflow.svg" width="36" height="36"/>
      {intent.invite ? <EmailInvitation id={intent.invite}/> : <OneTimeLink {...intent}/>}
      <a href="/">返回首页</a>
    </section>
  </main>
}
