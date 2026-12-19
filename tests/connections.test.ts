import { expect, describe, it, vi } from 'vitest'
import { account } from '../src/account'
import { createRegistry } from '../src/connectors'
import { connectors, links, invoke } from '../src/connections'
import { randomCode } from '../src/http'
import { identify } from '../src/identity'
import type { Metadata } from '../src/platform'
import type { RequestScope, Services } from '../src/services'
import { memoryDatabase } from './memory-db'

const action={
  name:'inventory.modify',description:'Inventory adjustment',url:'https://example.org/items/{id}',method:'PATCH' as const,
  inputs:{id:'string' as const,count:'number' as const},fields:['count'],token:randomCode(),
}
const args={id:'F 3',count:12}

async function setup(){
  const db=memoryDatabase()
  const services:Services={db,registry:createRegistry([]),cipher:randomCode(),rooms:{dispatch:vi.fn()},assets:vi.fn()}
  const request=(path:string,method:string,data?:unknown)=>new Request('https://ink.example.org/api/'+path,{
    method,body:JSON.stringify(data),headers:{'Content-Type':'application/json'},
  })
  const create=async()=>{
    const req=request('session','POST',{})
    const result=await account(req,{db,user:null,disconnect:vi.fn()})
    const cookie=result.headers.get('Set-Cookie')!
    const user=await identify(db,new Request(req.url,{headers:{cookie}}))
    const info=await result.json() as any
    return {user:user!,space:info.workspaces[0].id as string}
  }
  const {user,space}=await create(),other=(await create()).user
  const grants={connections:[action.name],collections:{}}
  const id=crypto.randomUUID()
  const meta:Metadata={id,title:'Demo',kind:'html',projectId:user.active,updatedAt:new Date().toISOString(),revision:1,publishedRevision:1,
    canEdit:true,canRead:true,draftManifest:grants,manifest:grants,bundle:null,draftBundle:null}
  await db.run('INSERT INTO artifacts(id,project,title,kind,revision,updated) VALUES(?,?,?,?,?,?)',id,user.active,'Test','html',1,meta.updatedAt)
  const scope:RequestScope={req:request('rooms/'+id,'GET'),services,user,id,reader:false,headers:new Headers(),meta:async()=>meta}
  const add=async(workspace:string|null,definition=action)=>{
    const result=await connectors(request('connections','POST',{action:definition,workspace}),services,user)
    expect(result.status).toBe(201)
    const dto=await result.json() as {id:string}
    expect(JSON.stringify(dto)).not.toContain(action.token)
    return dto.id
  }
  const bind=(connection:string,audience:string)=>links({...scope,req:request('rooms/'+id+'/links','POST',{connection,audience})})
  const send=vi.fn(async(_url:string,_options:RequestInit)=>Response.json({count:12,debug:'private'}))
  return {db,user,other,request,space,services,meta,scope,add,bind,send}
}

describe('managed connections',()=>{
  it('keeps personal credentials encrypted and makes their grant specific to the author and room',async()=>{
    const {db,user,other,request,services,meta,scope,add,bind,send}=await setup()
    const id=await add(null)
    expect(JSON.stringify(await db.one('SELECT * FROM connections WHERE id=?',id))).not.toContain(action.token)
    expect((await bind(id,'public')).status).toBe(403)
    expect((await bind(id,'personal')).status).toBe(201)
    for(const rejected of [{...scope,user:other},{...scope,reader:true,user:null},{...scope,id:'different'}]) {
      expect((await invoke(rejected,meta,action.name,args,send)).status).toBe(403)
    }
    expect(send).not.toHaveBeenCalled()
    expect(await (await invoke(scope,meta,action.name,args,send)).json()).toEqual({count:12})
    const [target,options]=send.mock.calls[0]
    expect(target).toBe('https://example.org/items/F%203')
    expect(options.method).toBe('PATCH')
    expect(new Headers(options.headers).get('Authorization')).toBe('Bearer '+action.token)
    expect(options.body).toBe('{"count":12}')
    const activity=await connectors(request('connections/'+id+'/activity','GET'),services,user)
    const log=await activity.text()
    expect(log).not.toContain(action.token)
    expect(log).not.toContain(args.id)
    expect(log).toContain('PATCH')
    await connectors(request('connections/'+id,'DELETE'),services,user)
    expect((await invoke(scope,meta,action.name,args,send)).status).toBe(403)
  })
  it('shares writes within the chosen team and only enables visitors after an explicit grant and publication',async()=>{
    const {space,db,other,user,request,services,meta,scope,add,bind,send}=await setup()
    const id=await add(space)
    expect((await bind(id,'team')).ok).toBe(true)
    const guest={...scope,user:null,reader:true}
    expect((await invoke(guest,meta,action.name,args,send)).status).toBe(403)
    expect((await invoke({...scope,user:other},meta,action.name,args,send)).status).toBe(403)
    await db.run("INSERT INTO members VALUES(?,?,'edit')",space,other.id)
    expect((await invoke({...scope,user:other},meta,action.name,args,send)).ok).toBe(true)
    expect((await bind(id,'public')).status).toBe(201)
    expect((await invoke(guest,{...meta,manifest:{connections:[],collections:{}}},action.name,args,send)).status).toBe(403)
    expect((await invoke(guest,meta,action.name,args,send)).ok).toBe(true)
    expect((await connectors(request('connections/'+id,'DELETE'),services,other)).status).toBe(403)
    const renamed=await connectors(request('connections/'+id,'PATCH',{token:'rotated'}),services,user)
    expect(renamed.ok).toBe(true)
    await invoke(guest,meta,action.name,args,send)
    expect(new Headers(send.mock.calls.at(-1)![1].headers).get('Authorization')).toBe('Bearer rotated')
    await links({...scope,req:request('rooms/'+meta.id+'/links/'+id,'DELETE')},id)
    expect((await invoke(guest,meta,action.name,args,send)).status).toBe(403)
  })
  it('runs MCP initialization, fragmented events and tool calls with a short-lived protocol session',async()=>{
    const send=vi.fn(async(_url:string,init:RequestInit)=>{
      const headers=new Headers(init.headers)
      if(init.method==='DELETE') return new Response(null,{status:204})
      const {id,method,params}=JSON.parse(String(init.body))
      if(method==='initialize') return Response.json({id,result:{protocolVersion:'2025-11-25'}},{headers:{'mcp-session-id':'one-session'}})
      expect(headers.get('mcp-session-id')).toBe('one-session')
      if(method==='notifications/initialized')return new Response(null,{status:202})
      expect(params).toEqual({name:'update',arguments:args})
      const body=new ReadableStream({start(ctrl){
        const value=JSON.stringify({id,result:{content:[{type:'text',text:'ok'}]}})
        for(const fragment of [': ping\r\n\r\n','event: message\r\ndata: ',value.slice(0,12),value.slice(12),'\r\n\r\n'])ctrl.enqueue(new TextEncoder().encode(fragment))
        ctrl.close()
      }})
      return new Response(body,{headers:{'Content-Type':'text/event-stream'}})
    })
    const registry=createRegistry([{...action,url:'https://example.org/mcp',method:'MCP',tool:'update',fields:['content']}],send)
    const response=await registry.invoke(action.name,args)
    expect(await response.json()).toEqual({content:[{type:'text',text:'ok'}]})
    expect(send.mock.calls.at(-1)![1].method).toBe('DELETE')
  })
})
