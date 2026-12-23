import { Rows } from './shell/Wait'
import { useEffect, useState } from 'react'
import { capabilities, manifest, type Project } from '../src/domain'
import Dock from './shell/Dock'
import ConnectionForm from './ConnectionForm'
import ConnectionOAuth, { type Provider } from './ConnectionOAuth'
import { workspaceApi as api, type WorkspaceInfo, type RunTask } from './workspace-api'
import './workspace.css'

type Props={id:string;project:Project}
type Action={id:string;name:string;description:string;method:string;workspace:string|null;fields:string[];oauth?:string}
type Binding={name:string;connection:string;audience:string}

function Personal({id,project}:Props) {
  const [account,setAccount]=useState<WorkspaceInfo>()
  const [actions,setActions]=useState<Action[]>([])
  const [providers,setProviders]=useState<Provider[]>([])
  const [defaults,setDefaults]=useState<string[]>([])
  const [links,setLinks]=useState<Binding[]>([])
  const [busy,setBusy]=useState(false)
  const [error,report]=useState('')
  const [message,notify]=useState('')
  const [adding,add]=useState('')
  const [confirm,select]=useState('')
  const base='p/'+id+'/links'
  const server=manifest(project).serverConnections??[]
  const run:RunTask=task=>{
    setBusy(true)
    report('')
    task().catch(e=>report(e instanceof Error?e.message:'操作失败，请重试。')).finally(()=>setBusy(false))
  }
  async function load() {
    const [items,bindings]=await Promise.all([
      api<{connections:Action[];providers?:Provider[]}>('connections'),
      api<{links:Binding[]}>(base),
    ])
    setActions(items.connections.filter(item=>!item.workspace))
    setProviders(items.providers??[])
    setLinks(bindings.links.filter(item=>item.audience==='personal'))
    select('')
  }
  async function open() {
    const session=await api<WorkspaceInfo>('session','POST',{})
    const sdk=await api<{connections:{name:string}[]}>('sdk')
    await load()
    setDefaults(sdk.connections.map(item=>item.name))
    setAccount(session)
  }
  useEffect(()=>run(open),[id])

  function bind(item:Action,bound:boolean) {
    if(!bound&&confirm!==item.id){select(item.id);return}
    run(async()=>{
      if(bound) await api(base+'/'+item.id,'DELETE')
      else await api(base,'POST',{connection:item.id,audience:'personal'})
      await load()
      notify(bound?'已解除关联。此作品不能再使用这份个人授权。':'已关联。请回到作品重试刚才的操作。')
    })
  }

  return <div className="ink-space" aria-busy={busy}>
    {error&&<p role="alert">{error}</p>}
    {!account?(error?<button onClick={()=>run(open)}>重试</button>:<Rows label="正在读取个人操作" count={2} />):
      adding?<ConnectionForm {...{space:account.workspaces[0],run,busy,providers}} personalName={adding} done={name=>{
        add('')
        report('')
        if(name) run(async()=>{await load();notify('个人操作已保存，确认关联后作品才能使用。')})
      }}/>:<>
        <p>关联后，作品会使用你的账户调用同名操作。解除关联后，作品仍可使用作者开放的操作。</p>
        {message&&<p role="status">{message}</p>}
        {!!providers.length&&<ConnectionOAuth {...{providers,busy,run,notify}} reload={load}/>}
        {capabilities(project).connections.map(name=>{
          const item=actions.find(action=>action.name===name)
          const bound=!!item&&links.some(link=>link.connection===item.id)
          return <section key={name} className="ink-copy">
            <strong>{name}</strong>
            {defaults.includes(name)?<p>站点提供的公共操作，无需个人授权。</p>:<>
              <small>{server.includes(name)?'由作品的服务端调用':'由作品调用'} · {bound?'已关联个人账户':'未关联个人账户'}</small>
              {item?<>
                <p>{item.method} · {item.description||'个人操作'}{item.oauth?' · '+(providers.find(p=>p.id===item.oauth)?.label??item.oauth):''}</p>
                <small>{item.fields?.length?'返回给作品的字段为 '+item.fields.join('、'):'作品会收到服务返回的全部内容。'}</small>
                {confirm===item.id&&<p role="alert">允许此作品调用 {name}，无需逐次确认。{item.method==='GET'?'作品能读取返回结果。':'这项操作可能写入或删除外部数据。'}</p>}
                <div className="ink-line">
                  {confirm===item.id&&<button disabled={busy} onClick={()=>select('')}>取消</button>}
                  <button disabled={busy} className={bound?'':'ink-accent'} onClick={()=>bind(item,bound)}>
                    {bound?'解除关联':confirm===item.id?'确认关联':'使用我的账户'}
                  </button>
                </div>
              </>:<button disabled={busy} onClick={()=>{add(name);notify('');select('')}}>添加个人操作</button>}
            </>}
          </section>
        })}
      </>}
  </div>
}

export default function ReaderConnections(props:Props) {
  const [open,show]=useState(false)
  const close=()=>show(false)
  useEffect(()=>{
    if(!open) return
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape') show(false)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[open])
  return <div className="if-ui">
    <Dock reader title={open?'我的连接':undefined} toggle={()=>show(!open)} close={close}>
      <Personal {...props}/>
    </Dock>
  </div>
}
