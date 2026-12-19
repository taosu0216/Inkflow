import { useEffect, useState } from 'react'
import type { Role } from '../src/platform'
import {roleName,workspaceApi as api,type WorkspaceInfo,type Space,type RunTask} from './workspace-api'

type Props={info:WorkspaceInfo;space:Space;run:RunTask;agents:boolean;busy:boolean;refresh:()=>Promise<WorkspaceInfo>;roomId?:string}
type Member={id:string;name:string;role:Role}
type Grant={id:string;label?:string;role?:Role;expires:number}
const roles=<><option value="edit">可编辑</option><option value="comment">可评论</option><option value="read">只读</option></>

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

function AgentInstructions({project,roomId}:{project:string;roomId?:string}) {
  const [status,report]=useState<'copied'|'manual'>()
  const origin=location.origin
  const mcp=origin+'/mcp'+(roomId?'?room='+roomId:'')
  const note=[
    '请阅读 '+origin+'/llms.txt，用该站点提供的工具完成任务。',
    'INKFLOW_ORIGIN='+origin,
    'INKFLOW_PROJECT='+project,
    roomId?'请先读取现有作品 '+roomId+' 的最新草稿和评论。修改同一件作品，保留其他人的改动。':'新建作品请使用上面的项目。',
    'MCP 地址 '+mcp,
    '访问凭证由环境变量 INKFLOW_CREATE_KEY 提供。不要输出凭证或放进作品、源码和日志。',
    '请用独立浏览器检查草稿和手机布局。只有我明确要求时才发布。',
  ].join('\n')
  return <>
    <div className="ink-copy">
      <p>说明含{roomId?'当前作品、':''}项目和站点地址，不含访问凭证。请把凭证存入助手的环境变量 <code>INKFLOW_CREATE_KEY</code>。</p>
      <button onClick={async()=>{
        try {await navigator.clipboard.writeText(note);report('copied')}
        catch {report('manual')}
      }}>{status==='copied'?'说明已复制':'复制给 Agent 的说明'}</button>
      {status==='manual'&&<textarea aria-label="给 Agent 的说明" value={note} readOnly onFocus={e=>e.target.select()}/>}
    </div>
    <p><a href="/llms.txt" target="_blank" rel="noreferrer">阅读创作说明 ↗</a></p>
    <p>MCP 连接地址 <code>{mcp}</code></p>
  </>
}

export default function WorkspaceMembers({info,space,run,busy,agents,refresh,roomId}:Props){
  const [members,setMembers]=useState<Member[]>([])
  const [grants,setGrants]=useState<Grant[]>([])
  const [share,setShare]=useState<{label:string;value:string;invitation?:boolean}>()
  const [role,setRole]=useState<Exclude<Role,'owner'>>('edit')
  const [changedRole,setChangedRole]=useState(false)
  const [name,setName]=useState('')
  const [confirm,setConfirm]=useState('')
  const admin=space.role==='owner'
  const base='workspaces/'+space.id+'/'
  const endpoint=base+(agents?'tokens':'invitations')
  const load=async()=>{
    if(!agents) setMembers((await api<{members:Member[]}>(base+'members')).members)
    if(admin||agents) {
      const data=await api<{tokens?:Grant[];invitations?:Grant[]}>(endpoint)
      setGrants(data.tokens||data.invitations||[])
    }
  }
  useEffect(()=>run(load),[endpoint])
  function remove(path:string,id:string){
    if(confirm!==id){setConfirm(id);return}
    run(async()=>{await api(path,'DELETE');setShare(undefined);setConfirm('');await load()})
  }
  return <>
    {agents?<><p>授权 Agent 访问此空间的项目。它使用你的成员权限，凭证有效期 30 天。</p>
      <div className="ink-line">
        <input value={name} maxLength={40} aria-label="Agent 名称" placeholder="Agent 名称" onChange={e=>setName(e.target.value)}/>
        <button disabled={busy} className="ink-accent" onClick={()=>run(async()=>{
          const {token}=await api<{token:string}>(endpoint,'POST',{name})
          setShare({label:'访问凭证只显示一次，请妥善保存',value:token});setName('');await load()
        })}>生成凭证</button>
      </div>
    </>:<>
      <form className="ink-line" onSubmit={event=>{
        event.preventDefault()
        const name=new FormData(event.currentTarget).get('name')
        run(async()=>{await api('session','PATCH',{name});await refresh();await load()})
      }}>
        <input required maxLength={60} aria-label="我的昵称" name="name" defaultValue={info.user.name}/>
        <button disabled={busy}>修改昵称</button>
      </form>
      <div className="ink-list">{members.map(member=><div className="ink-line" key={member.id}>
        <span>{member.name}{member.id===info.user.id?'（我）':''}</span>
        {admin&&member.role!=='owner'?<>
          <select aria-label={member.name+'的权限'} value={member.role} disabled={busy}
            onChange={e=>run(async()=>{await api(base+'members/'+member.id,'PATCH',{role:e.target.value});await load()})}>{roles}</select>
          <button disabled={busy} onClick={()=>remove(base+'members/'+member.id,member.id)}>{confirm===member.id?'确认移除':'移除'}</button>
        </>:<small>{roleName[member.role]}</small>}
      </div>)}</div>
      {admin&&<><p>邀请成员加入整个空间，包含所有项目。</p>
        <div className="ink-line">
          <select aria-label="邀请权限" value={role} disabled={busy} onChange={e=>{
            setRole(e.target.value as Exclude<Role,'owner'>)
            if(share?.invitation){setShare(undefined);setChangedRole(true)}
          }}>{roles}</select>
          <button disabled={busy} className="ink-accent" onClick={()=>run(async()=>{
            const {code}=await api<{code:string}>(endpoint,'POST',{role})
            setChangedRole(false)
            setShare({invitation:true,label:'团队邀请链接 · '+roleName[role]+'，24 小时内可用一次',value:location.origin+'/#join='+code})
            await load()
          })}>生成团队邀请</button>
        </div>
        {changedRole&&grants.length>0&&<p role="status">请生成新链接。原邀请仍按原权限有效，可在下方撤销。</p>}
      </>}
    </>}
    {share&&<CopyValue key={share.value} {...share}/>}
    {agents&&<AgentInstructions key={roomId} project={info.activeProject} roomId={roomId}/>}
    {grants.length>0&&<div className="ink-list">{grants.map(item=><div className="ink-line" key={item.id}>
      <span>{item.label||(item.role&&roleName[item.role])}<small>{new Date(item.expires*1000).toLocaleString()} 失效</small></span>
      <button disabled={busy} onClick={()=>remove(endpoint+'/'+item.id,item.id)}>{confirm===item.id?'确认撤销':'撤销'}</button>
    </div>)}</div>}
    {!agents&&<details><summary>在另一台设备登录</summary>
      <p>这条链接能登录当前账户，请勿转发给他人。登录后，两个设备都能打开你的作品。</p>
      <button disabled={busy} onClick={()=>run(async()=>{
        const {code}=await api<{code:string}>('session/transfer','POST',{})
        setShare({label:'个人登录链接，10 分钟内可用一次',value:location.origin+'/#transfer='+code})
      })}>生成登录链接</button>
    </details>}
  </>
}
