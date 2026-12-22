import { useEffect, useState } from 'react'
import AgentSetup from './WorkspaceAgents'
import {workspaceApi as api,type WorkspaceInfo,type Space,type RunTask} from './workspace-api'

type Props={info:WorkspaceInfo;space:Space;run:RunTask;busy:boolean;roomId?:string}
type Grant={id:string;label?:string;expires:number}

export function CopyValue({label,value}:{label:string;value:string}){
  const [copied,set]=useState(false)
  const [show,display]=useState(false)
  return <div className="ink-copy">
    <p>{label}</p>
    <div className="ink-line">
      <input aria-label={label} readOnly value={value} type={show?'text':'password'} onFocus={e=>e.target.select()}/>
      <button onClick={()=>display(!show)}>{show?'隐藏':'显示'}</button>
      <button className="ink-accent" onClick={async()=>{
        try {await navigator.clipboard.writeText(value);set(true)} catch {display(true)}
      }}>{copied?'已复制':'复制'}</button>
    </div>
  </div>
}

export default function WorkspaceAssistants({info,space,run,busy,roomId}:Props){
  const [grants,setGrants]=useState<Grant[]>([])
  const [token,show]=useState('')
  const [name,setName]=useState('')
  const [confirm,setConfirm]=useState('')
  const endpoint='workspaces/'+space.id+'/tokens'
  const load=async()=>setGrants((await api<{tokens:Grant[]}>(endpoint)).tokens||[])
  useEffect(()=>run(load),[endpoint])
  return <><AgentSetup project={info.activeProject} roomId={roomId}/>
    <p>助手不能打开浏览器登录时，生成凭证填进它的密钥设置。凭证使用你的成员权限，30 天内有效。</p>
    <div className="ink-line">
      <input value={name} maxLength={40} aria-label="Agent 名称" placeholder="Agent 名称" onChange={e=>setName(e.target.value)}/>
      <button disabled={busy} className="ink-accent" onClick={()=>run(async()=>{
        show((await api<{token:string}>(endpoint,'POST',{name})).token);setName('');await load()
      })}>生成凭证</button>
    </div>
    {token&&<CopyValue key={token} label="访问凭证只显示一次，请妥善保存" value={token}/>}
    {grants.length>0&&<div className="ink-list">{grants.map(item=><div className="ink-line" key={item.id}>
      <span>{item.label}<small>{new Date(item.expires*1000).toLocaleString()} 失效</small></span>
      <button disabled={busy} onClick={()=>{
        if(confirm!==item.id){setConfirm(item.id);return}
        run(async()=>{await api(endpoint+'/'+item.id,'DELETE');show('');setConfirm('');await load()})
      }}>{confirm===item.id?'确认撤销':'撤销'}</button>
    </div>)}</div>}
  </>
}
