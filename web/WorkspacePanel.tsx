import { useEffect, useState, type FormEvent } from 'react'
import Folder from 'kubai-icons-react/icons/folder-open'
import Plus from 'kubai-icons-react/line/icons/plus'
import Chevron from 'kubai-icons-react/line/icons/chevron-right'
import type { Room } from '../sdk/client'
import type { Project } from '../src/domain'
import type { RoomSummary } from '../src/platform'
import { roleName, workspaceApi as api, type WorkspaceInfo, type RunTask } from './workspace-api'
import WorkspaceMembers from './WorkspaceMembers'
import Connections from './Connections'
import Upload from './bundle/Upload'
import { destinationFor, rememberDestination } from './shell/api'
import './workspace.css'

type Props={room?:Room;project:Project;change:(project:Project)=>void;close:()=>void}
const modes={works:'作品',people:'成员',connections:'连接器',agents:'Agent'}
const kinds={html:'网页',react:'应用',markdown:'Markdown',document:'文档',board:'白板',bundle:'项目包'}

export default function WorkspacePanel(props:Props){
  const [info,setInfo]=useState<WorkspaceInfo>()
  const [tab,select]=useState<keyof typeof modes>('works')
  const [rooms,setRooms]=useState<RoomSummary[]>()
  const [query,search]=useState('')
  const [found,setFound]=useState<(RoomSummary&{excerpt?:string})[]>()
  const [adding,showForm]=useState<'workspaces'|'projects'>()
  const [error,report]=useState('')
  const [busy,setBusy]=useState(false)
  const [switching,setSwitching]=useState(false)
  const [notice,setNotice]=useState('')
  const current=info?.activeProject
  const space=info?.workspaces.find(w=>w.projects.some(p=>p.id===current))
  const run:RunTask=task=>{
    setBusy(true)
    report('')
    setNotice('')
    task().catch(error=>report(error instanceof Error?error.message:'操作失败。')).finally(()=>setBusy(false))
  }
  const refresh=async(selected?:string)=>{
    const session=await api<WorkspaceInfo>('session','POST',{})
    session.activeProject=selected ?? destinationFor(props.room?.id,session)
    if (selected && props.room) rememberDestination(props.room.id,selected)
    setInfo(session)
    return session
  }
  useEffect(()=>run(async()=>{await refresh()}),[])
  useEffect(()=>{
    let active=true
    if(current){
      setRooms(undefined)
      api<{rooms:RoomSummary[]}>('rooms?project='+current).then(r=>{if(active)setRooms(r.rooms)}).catch(err=>{if(active)report(err.message)})
    }
    return ()=>{active=false}
  },[current])
  useEffect(()=>{
    setFound(undefined)
    if(!query.trim()) return
    let active=true
    const timer=setTimeout(()=>api<{rooms:RoomSummary[]}>('rooms?q='+encodeURIComponent(query.trim())).then(r=>{if(active)setFound(r.rooms)}).catch(err=>{if(active)report(err.message)}),250)
    return ()=>{active=false;clearTimeout(timer)}
  },[query])
  function create(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const name=new FormData(event.currentTarget).get('name')
    if(!adding||!name) return
    run(async()=>{
      const created=await api<{id:string;project?:string}>(adding,'POST',{name,workspace:space?.id})
      await refresh(created.project??created.id)
      showForm(undefined)
      setNotice('新作品会保存到这里。')
    })
  }
  if(!space||!info) return <div className="ink-space">{error?<><p role="alert">{error}</p><button onClick={()=>run(async()=>{await refresh()})}>重试</button></>:<p role="status">正在打开空间…</p>}</div>
  const canEdit=space.role==='owner'||space.role==='edit'
  return <div className="ink-space" aria-busy={busy}>
    <div className="ink-line">
      <Folder size={23} trigger="auto" color="currentColor"/>
      <select aria-label="当前空间与项目" disabled={busy} value={current} onChange={e=>{
        const activeProject=e.target.value
        setSwitching(true)
        run(async()=>{
          try {
            const next=await api<WorkspaceInfo>('session','PATCH',{activeProject})
            if(props.room) rememberDestination(props.room.id,next.activeProject)
            if(next.activeProject!==current) setRooms(undefined)
            setInfo(next)
            showForm(undefined)
            setNotice('已切换项目。现有作品保留在原项目。')
          } finally {setSwitching(false)}
        })
      }}>
        {info.workspaces.map(w=><optgroup key={w.id} label={w.name}>
          {w.projects.map(p=><option key={p.id} value={p.id}>{w.name} / {p.name}</option>)}
        </optgroup>)}
      </select>
      <small>{roleName[space.role]}</small>
    </div>
    <div className="ink-tabs">
      {Object.entries(modes).map(([key,label])=><button key={key} aria-pressed={tab===key}
        onClick={()=>{select(key as keyof typeof modes);report('');setNotice('')}}>{label}</button>)}
    </div>
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {switching?<p role="status">正在切换项目…</p>:tab==='works'?<>
      <input type="search" className="ink-find" aria-label="搜索作品" placeholder="搜索全部作品的标题和正文" maxLength={100} value={query} onChange={e=>search(e.target.value)}/>
      {query.trim()?!found?<p role="status">正在搜索…</p>:!found.length?<p role="status">没有找到「{query.trim()}」。</p>:<div className="ink-list">
        {found.map(item=><a key={item.id} href={'/room/'+item.id}>
          <span>{item.title}<small>{item.excerpt??kinds[item.kind]}</small></span><Chevron size={16} trigger="auto"/>
        </a>)}
      </div>:rooms===undefined||rooms.some(item=>item.projectId!==current)?<p>读取中…</p>:rooms.length===0?<div className="ink-empty">
        <strong>这个项目还没有作品</strong>
        <p>{canEdit?'保存草稿后，你可以从这里找到它。':'团队新增作品后，你可以从这里打开。'}</p>
      </div>:<div className="ink-list">
        {rooms.map(item=><a key={item.id} href={'/room/'+item.id} aria-current={item.id===props.room?.id?'page':undefined}>
          <span>{item.title}<small>{kinds[item.kind]} · {item.publishedRevision?'已发布':'草稿'}</small></span>
          <Chevron size={16} trigger="auto"/>
        </a>)}
      </div>}
      {adding?<form className="ink-line" onSubmit={create}>
        <input autoFocus required maxLength={60} name="name" aria-label="名称" placeholder={adding==='workspaces'?'空间名称':'项目名称'}/>
        <button type="button" onClick={()=>showForm(undefined)}>取消</button><button disabled={busy} className="ink-accent">创建</button>
      </form>:<div className="ink-line">
        {canEdit&&<button onClick={()=>showForm('projects')}><Plus size={15}/>新建项目</button>}
        <button onClick={()=>showForm('workspaces')}><Plus size={15}/>新建空间</button>
      </div>}
      {props.room&&!props.room.key&&canEdit&&<button className="ink-wide" disabled={busy} onClick={()=>run(async()=>{
        const result=await api<{id:string}>('rooms/'+props.room!.id+'/clone?project='+current,'POST',{})
        if(current) rememberDestination(result.id,current)
        location.href='/room/'+result.id
      })}>复制当前作品到此项目</button>}
      {canEdit&&<Upload room={props.room} project={props.project} close={props.close} projectId={current}/>}
    </>:tab==='connections'?<Connections key={space.id} {...props} {...{space,run,busy}}/>:
      <WorkspaceMembers key={current+'-'+tab} {...{info,space,run,busy}} agents={tab==='agents'} refresh={refresh}
        roomId={rooms?.find(item=>item.projectId===current&&item.id===props.room?.id)?.id}/>}
  </div>
}
