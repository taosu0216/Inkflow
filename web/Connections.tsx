import { useEffect, useState } from 'react'
import Plus from 'kubai-icons-react/line/icons/plus'
import { manifest, validateProject, type Project, type Room } from '../src/domain'
import { workspaceApi as api, type RunTask, type Space } from './workspace-api'
import ConnectionForm from './ConnectionForm'
import ConnectionOAuth, { type Provider } from './ConnectionOAuth'

type Item={id:string;name:string;description:string;workspace:string|null;owned:boolean;method:string;inputs:Record<string,unknown>;oauth?:string}
type Binding={connection:string;name:string;audience:'personal'|'team'|'public'}
type Activity={action:string;created:number;status:number}
type Props={run:RunTask;busy:boolean;space:Space;room?:Room;project:Project;change:(project:Project)=>void}
function sample(item:Item) {
  return Object.fromEntries(Object.entries(item.inputs).map(([name,type])=>[name,
    Array.isArray(type)?type[0]:type==='number'?1:type==='boolean'?true:type==='json'?{}:'']))
}
const labels={personal:'仅我',team:'空间成员',public:'所有读者'}
export default function Connections({run,busy,space,room,project,change}:Props) {
  const [items,setItems]=useState<Item[]>([])
  const [providers,setProviders]=useState<Provider[]>([])
  const [links,setLinks]=useState<Binding[]>([])
  const [active,select]=useState<string>()
  const [form,open]=useState(false)
  const [args,setArgs]=useState('{}')
  const [confirm,setConfirm]=useState('')
  const [result,display]=useState('')
  const [requestError,report]=useState('')
  const [message,notify]=useState('')
  const [events,setEvents]=useState<Activity[]>()
  const config=manifest(project)
  const base='rooms/'+room?.id+'/links'
  function expand(item?:Item){
    select(item?.id)
    display('')
    report('')
    setConfirm('')
    setEvents(undefined)
    setArgs(JSON.stringify(item?sample(item):{},null,2))
  }
  async function load(name?:string) {
    const {connections,providers=[]}=await api<{connections:Item[];providers?:Provider[]}>('connections?workspace='+space.id)
    setItems(connections)
    setProviders(providers)
    if(room) setLinks((await api<{links:Binding[]}>(base,'GET',undefined,room)).links)
    if(name) expand(connections.find(i=>i.name===name))
  }
  useEffect(()=>run(()=>load()),[space.id,room?.id])
  function bind(item:Item,audience:Binding['audience']){
    if(!room) return
    if(audience==='public'&&confirm!=='public'){setConfirm('public');return}
    run(async()=>{
      const needsDeclaration=!config.connections.includes(item.name)&&!config.serverConnections?.includes(item.name)
      if(needsDeclaration&&project.kind==='bundle') throw Error('请把操作名称写入项目包的 inkflow.json，再上传更新。')
      const draft={...project,files:{...project.files,'inkflow.json':JSON.stringify({...config,connections:[...config.connections,item.name]},null,2)}}
      if(needsDeclaration&&(validateProject(project).length||validateProject(draft).length)) throw Error('请先检查作品的权限声明和文件大小。')
      await api(base,'POST',{connection:item.id,audience},room)
      if(needsDeclaration)change(draft)
      setConfirm('')
      notify(needsDeclaration?'权限声明已加入草稿。请保存作品，发布后读者才能使用。':'使用范围已更新。')
      await load()
    })
  }
  if(form) return <ConnectionForm {...{space,busy,run,providers}} done={name=>{open(false);if(name)run(()=>load(name))}}/>
  return <>
    <div className="ink-line">
      <span><strong>外部服务</strong><small>每个操作都有独立的使用范围。</small></span>
      <button onClick={()=>open(true)}><Plus size={16} trigger="auto"/>添加操作</button>
    </div>
    {!room&&<p>请保存作品，再关联云端操作。</p>}
    {message&&<p role="status">{message}</p>}
    {!!providers.length&&<ConnectionOAuth {...{providers,busy,run,notify}} reload={load}/>}
    {items.length===0&&<div className="ink-empty"><strong>连接应用和数据源</strong><p>用服务地址添加查询、写入或删除操作，也可以选择云端 MCP 工具。</p></div>}
    {items.map(item=>{
      const binding=links.find(l=>l.connection===item.id)
      const selected=active===item.id
      const canManage=item.owned||space.role==='owner'&&item.workspace
      return <div key={item.id} className="ink-connector">
        <button className="ink-item" aria-expanded={selected} onClick={()=>expand(selected?undefined:item)}>
          <span>{item.name}<small>{item.method} · {item.workspace?'团队':'个人'}</small></span>
          <small>{binding?'已关联 · '+labels[binding.audience]:'设置'}</small>
        </button>
        {selected&&<div className="ink-stack">
          {item.description&&<p>{item.description}</p>}
          {item.oauth&&<small>授权服务 · {providers.find(p=>p.id===item.oauth)?.label??item.oauth}</small>}
          {config.serverConnections?.includes(item.name)&&<small>限作品服务端调用</small>}
          <code>{config.serverConnections?.includes(item.name)?'env.':''}inkflow.call('{item.name}', {JSON.stringify(sample(item))})</code>
          {room&&<>
            <div className="ink-line">
              {item.workspace?<><button disabled={busy||binding?.audience==='team'} onClick={()=>bind(item,'team')}>供团队使用</button>
                {canManage&&<button disabled={busy||binding?.audience==='public'} onClick={()=>bind(item,'public')}>{confirm==='public'?'确认开放':'供所有读者使用'}</button>}</>
                :<button disabled={busy||!!binding} onClick={()=>bind(item,'personal')}>关联到此作品</button>}
            </div>
            {confirm==='public'&&<p role="alert">打开发布链接的人都能调用这项操作。若操作会改动外部数据，他们也能写入或删除。</p>}
            {binding&&<button disabled={busy} onClick={()=>run(async()=>{
              await api(base+'/'+item.id,'DELETE',undefined,room)
              await load()
              notify('已解除关联，作品无法继续使用这份授权。')
            })}>解除关联</button>}
          </>}
          <details>
            <summary>试用此操作</summary>
            <p>请求会发送给真实服务，写入和删除会生效。</p>
            <textarea aria-label="试用参数" spellCheck={false} value={args} onChange={e=>{setArgs(e.target.value);report('');display('')}}/>
            <button disabled={busy} onClick={()=>run(async()=>{
              display('')
              report('')
              let input
              try {input=JSON.parse(args)}catch{report('请检查试用参数的 JSON 格式。');return}
              try {
                const result=await api('connections/'+item.id+'/invoke','POST',{input})
                display(JSON.stringify(result,null,2).slice(0,2400))
              } catch(error) {
                const warn=item.method==='GET'?'':'写入或删除可能已生效，请核对服务中的记录再决定是否重发。'
                report(warn+(error instanceof Error&&error.name==='Error'?error.message:'没有收到结果，请检查网络。'))
              }
            })}>{requestError?'重新发送请求':'发送请求'}</button>
            {requestError&&<p role="alert">{requestError}</p>}
            {result&&<pre>{result}</pre>}
          </details>
          {canManage&&<><div className="ink-line">
            <button disabled={busy} onClick={()=>run(async()=>setEvents((await api<{events:Activity[]}>('connections/'+item.id+'/activity')).events))}>使用记录</button>
            <button disabled={busy} onClick={()=>{
              if(confirm!=='delete'){setConfirm('delete');return}
              run(async()=>{await api('connections/'+item.id,'DELETE');expand();await load();notify('操作已删除，所有关联均已取消。')})
            }}>{confirm==='delete'?'确认删除所有关联':'删除操作'}</button>
          </div>
          {events&&(events.length?events.slice(0,6).map((event,i)=><small key={i}>{new Date(event.created*1000).toLocaleString()} · {event.action} · {event.status<300?'成功':'失败'}</small>):<p>还没有调用记录。</p>)}
          </>}
        </div>}
      </div>
    })}
  </>
}
