import { useState } from 'react'
import { RequestError } from '../src/errors'
import { workspaceApi } from './workspace-api'
import './workspace.css'

export default function Join(){
  const [intent]=useState(()=>{
    const params=new URLSearchParams(location.hash.slice(1))
    const transfer=params.has('transfer')
    const code=params.get(transfer?'transfer':'join')
    history.replaceState(null,'','/')
    return {transfer,code}
  })
  const [busy,setBusy]=useState(false)
  const [failure,setFailure]=useState<'invalid'|'temporary'>()
  const submit=async()=>{
    setBusy(true)
    setFailure(undefined)
    let redeeming=false
    try {
      if(!intent.transfer) await workspaceApi('session','POST',{})
      redeeming=true
      await workspaceApi('session/'+(intent.transfer?'transfer':'join'),'POST',{code:intent.code})
      // The front page says nothing about teams. The panel shows what the visitor can now open.
      location.replace('/new?open=workspace')
    } catch(error) {
      // Only a rejection of the one-time code says anything about the link.
      const invalid=redeeming && error instanceof RequestError && (error.status===400 || error.status===403)
      setFailure(invalid?'invalid':'temporary')
      setBusy(false)
    }
  }
  return <main className="ink-join if-ui">
    <section className="ink-space">
      <img alt="inkFlow" src="/inkflow.svg" width="36" height="36"/>
      <h1>{intent.transfer?'在此设备登录':'加入团队空间'}</h1>
      <p>{intent.transfer?'登录会切换当前账户。请确认这是自己生成的链接。':'加入后会打开「空间与项目」，团队共享的作品都在里面。'}</p>
      {failure==='invalid' ? <p role="alert">这条链接已失效或已使用，请重新生成。</p> : <>
        {failure==='temporary' && <p role="alert">暂时无法确认结果。请检查网络后重试，或返回首页查看{intent.transfer?'当前账户':'团队空间'}。</p>}
        <button className="ink-accent" disabled={busy} onClick={submit}>{failure?'重试':intent.transfer?'切换账户':'接受邀请'}</button>
      </>}
      <a href="/">返回首页</a>
    </section>
  </main>
}
