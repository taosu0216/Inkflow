import { useEffect, useState } from 'react'
import { workspaceApi as api, type RunTask } from './workspace-api'

export type Provider={
  id:string;label:string;resource:string;scopes:string[];connected:boolean;expired:boolean;actions:number;unavailable?:boolean
}
type Props={providers:Provider[];run:RunTask;busy:boolean;reload:()=>Promise<void>;notify:(message:string)=>void}
const path=(id:string)=>'connections/oauth/'+id

export default function ConnectionOAuth({providers,run,busy,reload,notify}:Props) {
  const [waiting,wait]=useState('')
  const [confirm,select]=useState('')
  function refresh(){
    wait('')
    run(reload)
  }
  useEffect(()=>{
    if(!waiting||!window.BroadcastChannel) return
    const channel=new BroadcastChannel('inkflow:oauth')
    channel.onmessage=event=>{
      notify(event.data===true?'授权成功。添加操作时可选择这个账户。':'未能授权。请查看授权页的提示。')
      refresh()
    }
    return ()=>channel.close()
  },[waiting,run,reload])

  function connect(provider:Provider) {
    const popup=window.open('about:blank','_blank')
    if(!popup) {notify('浏览器拦截了授权页。请允许本站打开新窗口。');return}
    popup.opener=null
    popup.document.title='等待授权'
    popup.document.body.textContent='正在打开授权页…'
    wait(provider.id)
    select('')
    notify('')
    run(async()=>{
      try {
        const {url}=await api<{url:string}>(path(provider.id),'POST',{})
        if(new URL(url).protocol!=='https:') throw Error('授权地址需要使用 HTTPS。')
        popup.location.replace(url)
      } catch(error) {
        popup.close()
        wait('')
        throw error
      }
    })
  }
  function revoke(id:string) {
    run(async()=>{
      const result=await api<{remote:boolean}>(path(id),'DELETE')
      select('')
      notify(result.remote?'授权已撤销，相关操作和关联已删除。':'本网站已移除授权。请前往服务方的账户设置检查授权状态。')
      await reload()
    })
  }
  return <div className="ink-stack">
    <span><strong>外部账户</strong><small>服务方会请你确认权限。添加操作时可选择已授权的账户。</small></span>
    {providers.map(p=><div className="ink-copy" key={p.id}>
      <div className="ink-line">
        <span>{p.label}<small>{p.unavailable?'服务已停用':p.expired?'请撤销后重新授权':p.connected?'已授权 · '+p.actions+' 项操作':'未授权'}</small></span>
        {p.connected?
          <button type="button" aria-label={'撤销'+p.label+'授权'} disabled={busy} onClick={()=>select(p.id)}>撤销授权</button>:
          <button type="button" aria-label={'授权'+p.label} disabled={busy} onClick={()=>connect(p)}>授权</button>}
      </div>
      {p.resource&&<small>{p.resource}</small>}
      {!!p.scopes?.length&&<small>请求权限 · {p.scopes.join('、')}</small>}
      {waiting===p.id&&<button disabled={busy} onClick={refresh}>刷新授权状态</button>}
      {confirm===p.id&&<>
        <p role="alert">撤销会删除所有空间中使用这份授权的 {p.actions} 项操作，相关作品将无法继续调用。</p>
        <div className="ink-line">
          <button disabled={busy} onClick={()=>select('')}>取消</button>
          <button disabled={busy} onClick={()=>revoke(p.id)}>确认撤销</button>
        </div>
      </>}
    </div>)}
  </div>
}
