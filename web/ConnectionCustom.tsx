import { useState } from 'react'
import { manifest, validateProject, type Project, type Room } from '../src/domain'
import { workspaceApi as api, type RunTask, type Space } from './workspace-api'
import type { Provider } from './ConnectionOAuth'

export type Item={id:string;name:string;description:string;workspace:string|null;owned:boolean;method:string;inputs:Record<string,unknown>;oauth?:string;account?:string}
export type Binding={connection:string;name:string;audience:'personal'|'team'|'public'}
type Activity={action:string;created:number;status:number}
type Props={item:Item;providers:Provider[];links:Binding[];run:RunTask;busy:boolean;space:Space;room?:Room;project:Project
  change:(project:Project)=>void;reload:()=>Promise<void>;notify:(message:string)=>void}
export function sample(item:Item) {
  return Object.fromEntries(Object.entries(item.inputs).map(([name,type])=>[name,
    Array.isArray(type)?type[0]:type==='number'?1:type==='boolean'?true:type==='json'?{}:'']))
}
const labels={personal:'仅我',team:'空间成员',public:'所有读者'}

/** Lets a work call an operation. A web page or app also has to declare the name it calls. */
export async function linkWork(item:Pick<Item,'id'|'name'>,audience:Binding['audience'],room:Room,project:Project,change:(project:Project)=>void) {
  const config=manifest(project)
  const needsDeclaration=!config.connections.includes(item.name)&&!config.serverConnections?.includes(item.name)
  if(needsDeclaration&&project.kind==='bundle') throw Error('请把操作名称写入项目包的 inkflow.json，再上传更新。')
  const draft={...project,files:{...project.files,'inkflow.json':JSON.stringify({...config,connections:[...config.connections,item.name]},null,2)}}
  if(needsDeclaration&&(validateProject(project).length||validateProject(draft).length)) throw Error('请先检查作品的权限声明和文件大小。')
  await api('rooms/'+room.id+'/links','POST',{connection:item.id,audience},room)
  if(needsDeclaration)change(draft)
  return needsDeclaration
}

/** An operation written by hand: one address, one method. */
export default function CustomOperation({item,providers,links,run,busy,space,room,project,change,reload,notify}:Props) {
  const [selected,select]=useState(false)
  const [args,setArgs]=useState(()=>JSON.stringify(sample(item),null,2))
  const [confirm,setConfirm]=useState('')
  const [result,display]=useState('')
  const [requestError,report]=useState('')
  const [events,setEvents]=useState<Activity[]>()
  const config=manifest(project)
  const base='rooms/'+room?.id+'/links'
  const binding=links.find(l=>l.connection===item.id)
  const canManage=item.owned||space.role==='owner'&&item.workspace
  function bind(audience:Binding['audience']){
    if(!room) return
    if(audience==='public'&&confirm!=='public'){setConfirm('public');return}
    run(async()=>{
      const declared=await linkWork(item,audience,room,project,change)
      setConfirm('')
      notify(declared?'权限声明已加入草稿。请保存作品，发布后读者才能使用。':'使用范围已更新。')
      await reload()
    })
  }
  return <div className="ink-connector">
    <button className="ink-item" aria-expanded={selected} onClick={()=>{select(!selected);setConfirm('');setEvents(undefined);display('');report('')}}>
      <span>{item.name}<small>自定义接口 · {item.method} · {item.workspace?'团队':'个人'}</small></span>
      <small>{binding?'已关联 · '+labels[binding.audience]:'设置'}</small>
    </button>
    {selected&&<div className="ink-stack">
      {item.description&&<p>{item.description}</p>}
      {item.oauth&&<small>授权服务 · {providers.find(p=>p.id===item.oauth)?.label??item.oauth}</small>}
      {config.serverConnections?.includes(item.name)&&<small>限作品服务端调用</small>}
      <code>{config.serverConnections?.includes(item.name)?'env.':''}inkflow.call('{item.name}', {JSON.stringify(sample(item))})</code>
      {room&&<>
        <div className="ink-line">
          {item.workspace?<><button disabled={busy||binding?.audience==='team'} onClick={()=>bind('team')}>供团队使用</button>
            {canManage&&<button disabled={busy||binding?.audience==='public'} onClick={()=>bind('public')}>{confirm==='public'?'确认开放':'供所有读者使用'}</button>}</>
            :<button disabled={busy||!!binding} onClick={()=>bind('personal')}>关联到此作品</button>}
        </div>
        {confirm==='public'&&<p role="alert">打开发布链接的人都能调用这项操作。若操作会改动外部数据，他们也能写入或删除。</p>}
        {binding&&<button disabled={busy} onClick={()=>run(async()=>{
          await api(base+'/'+item.id,'DELETE',undefined,room)
          await reload()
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
          run(async()=>{await api('connections/'+item.id,'DELETE');await reload();notify('操作已删除，所有关联均已取消。')})
        }}>{confirm==='delete'?'确认删除所有关联':'删除操作'}</button>
      </div>
      {events&&(events.length?events.slice(0,6).map((event,i)=><small key={i}>{new Date(event.created*1000).toLocaleString()} · {event.action} · {event.status<300?'成功':'失败'}</small>):<p>还没有调用记录。</p>)}
      </>}
    </div>}
  </div>
}
