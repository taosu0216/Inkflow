import { useState, type FormEvent } from 'react'
import { workspaceApi as api, type RunTask, type Space } from './workspace-api'
import { Pick } from './shell/Pick'
import type { Provider } from './ConnectionOAuth'

type Tool={name:string;description?:string;readOnly?:boolean;inputSchema?:{properties?:Record<string,{type?:string}>;required?:string[]}}
type Props={space:Space;run:RunTask;busy:boolean;done:(name?:string)=>void;providers:Provider[];personalName?:string;account?:string}
const methods=['GET','POST','PUT','PATCH','DELETE','MCP']

function inputsFor(tool?:Tool) {
  const properties=tool?.inputSchema?.properties??{}
  const names=tool?.inputSchema?.required??Object.keys(properties)
  return Object.fromEntries(names.map(k=>{
    const type=properties[k]?.type
    return [k,type==='integer'?'number':['number','string','boolean'].includes(type??'')?type:'json']
  }))
}

/** A few fixed answers, all in sight. */
function Choice({label,value,options,pick}:{label:string;value:string;options:string[][];pick:(value:string)=>void}) {
  return <div className="ink-tabs" role="group" aria-label={label}>
    {options.map(([id,name])=><button key={id} type="button" aria-pressed={value===id} onClick={()=>pick(id)}>{name}</button>)}
  </div>
}

export default function ConnectionForm({space,run,busy,done,providers,personalName,account}:Props) {
  const [method,setMethod]=useState('GET')
  const [token,setToken]=useState('')
  const [header,setHeader]=useState(account?'oauth:'+account:'Authorization')
  const [url,setUrl]=useState(providers.find(p=>p.id===account)?.resource??'')
  const [reads,setReads]=useState(false)
  const [name,setName]=useState(personalName??'')
  const [shared,setShared]=useState(false)
  const [inputs,setInputs]=useState('{}')
  const [fields,setFields]=useState('')
  const [body,setBody]=useState('')
  const [tool,setTool]=useState('')
  const [tools,setTools]=useState<Tool[]>([])
  const [discoveryError,report]=useState('')
  const isMcp=method==='MCP'
  const connected=providers.filter(p=>p.connected&&!p.expired)
  const selected=connected.find(p=>header==='oauth:'+p.id)
  const auth=selected?{}:{token:token||undefined,header}
  function credential(value:string){
    report('')
    setHeader(value)
    setToken('')
    setTools([])
    setTool('')
    const account=connected.find(p=>value==='oauth:'+p.id)
    if(account&&(!url||!url.startsWith(account.resource)))setUrl(account.resource)
  }
  function choose(value:string,items=tools) {
    const item=items.find(x=>x.name===value)
    setTool(value)
    setReads(!!item?.readOnly)
    setInputs(JSON.stringify(inputsFor(item),null,2))
    if(item&&!personalName) setName(('mcp.'+item.name).slice(0,64))
  }
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const description=new FormData(event.currentTarget).get('description')
    run(async()=>{
      let params
      try{params=JSON.parse(inputs||'{}')}catch{throw Error('参数格式不对。请填写一个 JSON 对象。')}
      if(!params||typeof params!=='object'||Array.isArray(params)) throw Error('参数需要使用键值对。')
      for(const match of url.matchAll(/\{([\w.-]+)\}/g)) if(!Object.hasOwn(params,match[1])) params[match[1]]='string'
      const action={
        name,description,url,method,inputs:params,...auth,
        fields:fields.split(/[,，]/).map(x=>x.trim()).filter(Boolean),
        tool:isMcp?tool:undefined,body:body||undefined,
        reads:(isMcp||method==='POST')&&reads||undefined,
      }
      await api('connections','POST',{workspace:shared&&!personalName?space.id:null,action,oauth:selected?.id})
      done(name)
    })
  }
  return <form className="ink-connection-form" onSubmit={submit}>
    <div className="ink-line">
      <strong>添加云端操作</strong>
      <button type="button" disabled={busy} onClick={()=>done()}>取消</button>
    </div>
    {personalName&&<p>这项操作属于你的个人账户。保存后，请确认是否允许作品使用。</p>}
    <div className="ink-field">操作方式
      <Choice label="操作方式" value={method} options={methods.map(m=>[m,m])}
        pick={m=>{setMethod(m);setBody('');setTool('');setTools([]);report('')}}/>
    </div>
    <label>服务地址
      <input autoCapitalize="none" autoCorrect="off" type="url" required pattern="https://.+" placeholder={isMcp?'https://example.org/mcp':'https://example.org/items/{id}'} value={url}
        onChange={e=>{setUrl(e.target.value);setTools([]);setTool('');report('')}}/>
    </label>
    <details open={!!token||!!connected.length||undefined}>
      <summary>访问凭证（可选）</summary>
      <div className="ink-stack">
        <Choice label="凭证类型" value={header} pick={credential}
          options={[...connected.map(p=>['oauth:'+p.id,p.label+' · 已授权']),['Authorization','Bearer'],['X-API-Key','X-API-Key']]}/>
        {!selected&&<input placeholder="仅发送给此服务" type="password" aria-label="访问凭证" value={token} autoComplete="new-password" onChange={e=>setToken(e.target.value)}/>}
      </div>
      {selected&&<p>账户授权的服务地址为 {selected.resource}</p>}
    </details>
    {isMcp&&<>
      <button disabled={busy||!url} type="button" onClick={()=>run(async()=>{
        report('')
        try {
          const {tools:list}=await api<{tools:Tool[]}>('connections/discover','POST',{url,...auth,oauth:selected?.id})
          if(!list.length) throw Error('服务没有提供工具。')
          setTools(list)
          choose(list[0].name,list)
        } catch(error) {
          report(error instanceof Error&&error.name==='Error'?error.message:'无法读取工具，请检查网络。')
        }
      })}>{discoveryError?'重新读取可用工具':'读取可用工具'}</button>
      {discoveryError&&<p role="alert">{discoveryError}</p>}
      {tools.length?<><div className="ink-field">选择工具<Pick label="选择工具" value={tool} change={value=>choose(value)} choices={tools.map(t=>({value:t.name,label:t.name}))}/></div>
        <p>{tools.find(t=>t.name===tool)?.description?.slice(0,240)}</p></>:<label>工具名称<input required value={tool} onChange={e=>setTool(e.target.value)}/></label>}
    </>}
    <label>作品调用的名称<input required readOnly={!!personalName} pattern="[a-z][a-zA-Z0-9._\-]{0,63}" maxLength={64} placeholder="items.list" value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>用途<input name="description" maxLength={240} placeholder="这项操作可以做什么？"/></label>
    {(isMcp||method==='POST')&&<label className="ink-check-label"><input type="checkbox" checked={reads} onChange={e=>setReads(e.target.checked)}/>
      只查询，不改数据。勾选后可以放进文档做实时数据。</label>}
    <details open={isMcp&&tools.length>0||undefined}>
      <summary>输入参数和返回字段</summary>
      <p>每项参数指定类型，可用 string、number、boolean 或 json。地址里的花括号参数默认为字符串。</p>
      <textarea aria-label="输入参数" spellCheck={false} value={inputs} onChange={e=>setInputs(e.target.value)} placeholder={'{"count":"number"}'}/>
      {!['GET','MCP'].includes(method)&&<label>作为完整请求内容的参数<input value={body} onChange={e=>setBody(e.target.value)} placeholder="留空发送全部未用参数"/></label>}
      <label>允许作品读取的字段<input value={fields} onChange={e=>setFields(e.target.value)} placeholder="逗号分隔，留空返回全部"/></label>
    </details>
    {!personalName&&['owner','edit'].includes(space.role)&&<div className="ink-field">使用范围
      <Choice label="使用范围" value={shared?'team':'private'} pick={value=>setShared(value==='team')}
        options={[['private','仅我自己'],['team',space.name+' 的成员']]}/>
    </div>}
    {shared&&<p>成员可以使用这份授权调用此操作，包括写入和删除。凭证由服务器保管。</p>}
    <button disabled={busy} className="ink-accent">保存操作</button>
  </form>
}
