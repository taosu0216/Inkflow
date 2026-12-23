import { Rows } from './shell/Wait'
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, Plug } from 'lucide-react'
import { manifest, type Project, type Room } from '../src/domain'
import { workspaceApi as api, type RunTask, type Space } from './workspace-api'
import { AddService } from './connect/AddService'
import { accountLine, loadServices, said, type Ability, type Listing } from './connect/api'
import { ServiceIcon } from './connect/icons'
import { useLevels } from './connect/levels'
import { ServicePage } from './connect/Services'
import { Tile } from './connect/Tile'
import ConnectionForm from './ConnectionForm'
import ConnectionOAuth, { type Provider } from './ConnectionOAuth'
import CustomPage, { linkWork, type Binding, type Item } from './ConnectionCustom'

type Props={run:RunTask;busy:boolean;space:Space;room?:Room;project:Project;change:(project:Project)=>void}
type Data=Listing&{custom:Item[];providers:Provider[];links:Binding[]}

/** What this person has connected, and how to connect more. One account or interface opens in place of the list. */
export default function Connections({run,busy,space,room,project,change}:Props) {
  const [data,keep]=useState<Data>()
  const [own,custom]=useState(false)
  const [message,notify]=useState('')
  const [error,report]=useState('')
  const home=useRef<HTMLDivElement>(null)
  const {open,moved,height,enter,back,heading}=useLevels(home)
  async function load() {
    const [listing,{connections,providers=[]},linked]=await Promise.all([
      loadServices(space.id),
      api<{connections:Item[];providers?:Provider[]}>('connections?workspace='+space.id),
      room?api<{links:Binding[]}>('rooms/'+room.id+'/links','GET',undefined,room):{links:[]},
    ])
    keep({...listing,custom:connections.filter(item=>!item.account),providers,links:linked.links})
  }
  useEffect(()=>{load().catch(problem=>report(said(problem)))},[space.id,room?.id])
  const service=data?.services.find(item=>item.id===open), mine=data?.custom.find(item=>item.id===open)
  const name=service?.name??mine?.name
  useEffect(()=>{
    if(!heading||!name) return
    heading({name,back})
    return ()=>heading(undefined)
  },[heading,name])
  // What was open is gone, such as after disconnecting it.
  useEffect(()=>{if(open&&data&&!name) back()},[open,data,name])
  if(!data) return error?<p role="alert">{error}</p>:<Rows label="正在读取连接器" shape="tiles" count={6} />
  const config=manifest(project)
  const code=room&&!['document','board'].includes(project.kind)
  const allow=code?{
    allowed:(ability:Ability)=>data.links.some(link=>link.connection===ability.id)&&[...config.connections,...config.serverConnections??[]].includes(ability.name),
    use:async(ability:Ability)=>{
      if(await linkWork(ability,service?.shared?'team':'personal',room,project,change)) notify('已写进网页的权限声明。请保存作品。')
    },
  }:undefined
  return <>
    {message&&<p role="status">{message}</p>}
    <div className="ink-home" ref={home} hidden={!!name} data-back={moved||undefined}>
      {(data.services.length>0||data.custom.length>0)&&<div className="ink-connected" role="group" aria-label="已连接">
        <h3>已连接</h3>
        <ul className="ink-tiles">
          {data.services.map(item=><Tile key={item.id} page={item.id} name={item.name} account={item.closing?'正在断开':accountLine(item,data.services)} expired={item.expired}
            mark={<ServiceIcon service={item.service} name={item.name}/>} press={()=>enter(item.id)}/>)}
          {data.custom.map(item=><Tile key={item.id} page={item.id} name={item.name} mark={<Plug className="ink-mark" strokeWidth={1.75}/>} press={()=>enter(item.id)}/>)}
        </ul>
      </div>}
      <div className="ink-adding" role="group" aria-label="添加">
        <h3>添加</h3>
        {/* A new account opens its page, so what it can do is seen at once. */}
        <AddService offers={data.offers} done={id=>{load().then(()=>{if(id) enter(id)},problem=>report(said(problem)))}}/>
        {error&&<p role="alert">{error}</p>}
        <button type="button" className="ink-quiet" aria-expanded={own} onClick={()=>custom(!own)}>自定义接口</button>
        {own&&<>
          {!!data.providers.length&&<ConnectionOAuth {...{busy,run,notify}} providers={data.providers} reload={load}/>}
          <ConnectionForm {...{space,busy,run}} providers={data.providers} done={name=>{custom(false);if(name)run(load)}}/>
        </>}
      </div>
    </div>
    {name&&<div className="ink-second" key={open} style={{minHeight:height}}>
      {/* Beside a work the panel's own title is the way back. */}
      {!heading&&<button type="button" className="ink-quiet ink-return" autoFocus onClick={back}><ChevronLeft size={16} strokeWidth={1.75}/>{name}</button>}
      {service&&<ServicePage key={service.id} service={service} canShare={data.canShare} alone={data.alone} workspace={space.id} reload={load} enter={enter} allow={allow}/>}
      {mine&&<CustomPage key={mine.id} item={mine} {...{run,busy,space,room,project,change,notify}} providers={data.providers} links={data.links} reload={load}/>}
    </div>}
  </>
}
