import { useEffect, useState } from 'react'
import { manifest, type Project, type Room } from '../src/domain'
import { workspaceApi as api, type RunTask, type Space } from './workspace-api'
import { AddService } from './connect/AddService'
import { loadServices, said, type Ability, type Listing } from './connect/api'
import { Services } from './connect/Services'
import ConnectionForm from './ConnectionForm'
import ConnectionOAuth, { type Provider } from './ConnectionOAuth'
import CustomOperation, { linkWork, type Binding, type Item } from './ConnectionCustom'

type Props={run:RunTask;busy:boolean;space:Space;room?:Room;project:Project;change:(project:Project)=>void}
type Data=Listing&{custom:Item[];providers:Provider[];links:Binding[]}

/** What this person has connected, and how to connect more. */
export default function Connections({run,busy,space,room,project,change}:Props) {
  const [data,keep]=useState<Data>()
  const [open,show]=useState<string>()
  const [own,custom]=useState(false)
  const [message,notify]=useState('')
  const [error,report]=useState('')
  async function load() {
    const [listing,{connections,providers=[]},linked]=await Promise.all([
      loadServices(space.id),
      api<{connections:Item[];providers?:Provider[]}>('connections?workspace='+space.id),
      room?api<{links:Binding[]}>('rooms/'+room.id+'/links','GET',undefined,room):{links:[]},
    ])
    keep({...listing,custom:connections.filter(item=>!item.account),providers,links:linked.links})
  }
  useEffect(()=>{load().catch(problem=>report(said(problem)))},[space.id,room?.id])
  if(!data) return error?<p role="alert">{error}</p>:<p role="status">正在读取连接器…</p>
  const config=manifest(project)
  const code=room&&!['document','board'].includes(project.kind)
  const allow=code?{
    allowed:(ability:Ability)=>data.links.some(link=>link.connection===ability.id)&&[...config.connections,...config.serverConnections??[]].includes(ability.name),
    use:async(ability:Ability)=>{
      const shared=data.services.find(service=>service.actions.includes(ability))?.shared
      if(await linkWork(ability,shared?'team':'personal',room,project,change)) notify('已写进网页的权限声明。请保存作品。')
    },
  }:undefined
  return <>
    {message&&<p role="status">{message}</p>}
    {(data.services.length>0||data.custom.length>0)&&<div className="ink-connected" role="group" aria-label="已连接">
      <h3>已连接</h3>
      <Services services={data.services} canShare={data.canShare} workspace={space.id} open={open} show={show} reload={load} allow={allow}/>
      {data.custom.map(item=><CustomOperation key={item.id} {...{item,run,busy,space,room,project,change,notify}} providers={data.providers} links={data.links} reload={load}/>)}
    </div>}
    <div className="ink-adding" role="group" aria-label="添加">
      <h3>添加</h3>
      <AddService offers={data.offers} picked={show} done={id=>{load().then(()=>show(id),problem=>report(said(problem)))}}/>
      {error&&<p role="alert">{error}</p>}
      <button type="button" className="ink-quiet" aria-expanded={own} onClick={()=>custom(!own)}>自定义接口</button>
      {own&&<>
        {!!data.providers.length&&<ConnectionOAuth {...{busy,run,notify}} providers={data.providers} reload={load}/>}
        <ConnectionForm {...{space,busy,run}} providers={data.providers} done={name=>{custom(false);if(name)run(load)}}/>
      </>}
    </div>
  </>
}
