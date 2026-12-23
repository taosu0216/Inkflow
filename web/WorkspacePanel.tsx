import { Rows } from './shell/Wait'
import { useEffect, useState, type FormEvent } from 'react'
import Plus from 'kubai-icons-react/line/icons/plus'
import Chevron from 'kubai-icons-react/line/icons/chevron-right'
import type { Room } from '../sdk/client'
import type { Project } from '../src/domain'
import type { RoomSummary } from '../src/platform'
import { roleName, workspaceApi as api, type WorkspaceInfo, type RunTask } from './workspace-api'
import WorkspaceAssistants from './WorkspaceMembers'
import { Account } from './shell/settings/Account'
import { People } from './shell/settings/People'
import './shell/settings.css'
import Connections from './Connections'
import Upload from './bundle/Upload'
import { Pick } from './shell/Pick'
import { destinationFor, rememberDestination } from './shell/api'
import { go } from './shell/router'
import './workspace.css'

// Without `close` the panel is part of /new, whose cards already create and upload.
type Props={tab:keyof typeof modes;room?:Room;project:Project;change:(project:Project)=>void;close?:()=>void}
const modes={works:'作品',people:'成员',connections:'连接器',agents:'Agent'}
const kinds={html:'网页',react:'应用',markdown:'Markdown',document:'文档',board:'白板',bundle:'应用'}

export default function WorkspacePanel(props:Props){
  const [info,setInfo]=useState<WorkspaceInfo>()
  const {tab}=props
  const [rooms,setRooms]=useState<RoomSummary[]>()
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
  // The panel stays while works change, and follows the one beside it.
  useEffect(()=>run(async()=>{await refresh()}),[props.room?.id])
  useEffect(()=>{
    let active=true
    if(current){
      setRooms(undefined)
      api<{rooms:RoomSummary[]}>('rooms?project='+current).then(r=>{if(active)setRooms(r.rooms)}).catch(err=>{if(active)report(err.message)})
    }
    return ()=>{active=false}
  },[current])
  function create(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const name=new FormData(event.currentTarget).get('name')
    if(!adding||!name) return
    run(async()=>{
      const created=await api<{id:string;project?:string}>(adding,'POST',{name,workspace:space?.id})
      await refresh(created.project??created.id)
      showForm(undefined)
      setNotice('新作品会保存到这里。')
      window.dispatchEvent(new Event('inkflow:space'))
    })
  }
  if(!space||!info) return <div className="ink-space">{error?<><p role="alert">{error}</p><button onClick={()=>run(async()=>{await refresh()})}>重试</button></>:<Rows label="正在打开空间" />}</div>
  const canEdit=space.role==='owner'||space.role==='edit'
  return <div className="ink-space" aria-busy={busy}>
    {/* Beside a work, the sidebar already says which project this is. */}
    {!props.close&&<div className="ink-line">
      <Pick label="当前空间与项目" disabled={busy} value={current??''} change={activeProject=>{
        setSwitching(true)
        run(async()=>{
          try {
            const next=await api<WorkspaceInfo>('session','PATCH',{activeProject})
            if(props.room) rememberDestination(props.room.id,next.activeProject)
            if(next.activeProject!==current) setRooms(undefined)
            setInfo(next)
            showForm(undefined)
            setNotice('已切换项目。现有作品保留在原项目。')
            window.dispatchEvent(new Event('inkflow:space'))
          } finally {setSwitching(false)}
        })
      }} choices={info.workspaces.flatMap(w=>w.projects.map(p=>({value:p.id,label:p.name,group:w.name})))}/>
      <small>{roleName[space.role]}</small>
    </div>}
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {switching?<Rows label="正在切换项目" />:tab==='works'?<>
      {rooms===undefined||rooms.some(item=>item.projectId!==current)?<Rows label="正在读取作品" />:rooms.length===0?<div className="ink-empty">
        <strong>这个项目还没有作品</strong>
        <p>{!canEdit?'团队新增作品后，你可以从这里打开。':props.close?'保存草稿后，你可以从这里找到它。':'新建的作品会出现在这里。'}</p>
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
        {canEdit&&<button onClick={()=>showForm('projects')}><Plus size={15} trigger="auto"/>新建项目</button>}
        <button onClick={()=>showForm('workspaces')}><Plus size={15} trigger="auto"/>新建空间</button>
      </div>}
      {props.room&&!props.room.key&&canEdit&&<button className="ink-wide" disabled={busy} onClick={()=>run(async()=>{
        const result=await api<{id:string}>('rooms/'+props.room!.id+'/clone?project='+current,'POST',{})
        if(current) rememberDestination(result.id,current)
        go('/room/'+result.id)
      })}>复制当前作品到此项目</button>}
      {canEdit&&props.close&&<Upload room={props.room} project={props.project} close={props.close} projectId={current}/>}
    </>:tab==='connections'?<Connections key={space.id} {...props} {...{space,run,busy}}/>:
      tab==='people'?<><People {...{info,space,run,busy}}/><Account {...{info,run,busy,refresh}}/></>:
      <WorkspaceAssistants {...{info,space,run,busy}} roomId={rooms?.find(item=>item.projectId===current&&item.id===props.room?.id)?.id}/>}
  </div>
}
