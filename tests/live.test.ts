import { describe, expect, it, vi } from 'vitest'
import { account } from '../src/account'
import { createRegistry } from '../src/connectors'
import { connectors, links, liveBlock } from '../src/connections'
import { composeNative } from '../src/native'
import { randomCode } from '../src/http'
import { identify, type Identity } from '../src/identity'
import { at, lists, shape, suggest, unwrap, readiness } from '../src/live'
import type { Metadata } from '../src/platform'
import type { RequestScope, Services } from '../src/services'
import { memoryDatabase } from './memory-db'

const action={
  name:'orders.list',description:'订单列表',url:'https://example.org/orders?status={status}',method:'GET' as const,
  inputs:{status:'string' as const},fields:[] as string[],token:randomCode(),
}
const answer={data:{items:[{name:'甲',total:12,secret:'do-not-show',owner:{login:'ann',email:'a@example.org'}},{name:'乙',total:30,secret:'x',owner:null}]},debug:'hidden'}

async function setup(definition:object=action,block:object={}) {
  const db=memoryDatabase()
  let project:unknown
  const rooms={dispatch:vi.fn(async(_id:string,_op:string,request:Request)=>{
    const reader=new URL(request.url).pathname.startsWith('/api/p/')
    return Response.json(reader?project:{draft:project})
  })}
  const services:Services={db,registry:createRegistry([]),cipher:randomCode(),rooms,assets:vi.fn()}
  const request=(path:string,method:string,data?:unknown)=>new Request('https://ink.example.org/api/'+path,{
    method,body:data===undefined?undefined:JSON.stringify(data),headers:{'Content-Type':'application/json'},
  })
  const create=async()=>{
    const req=request('session','POST',{})
    const result=await account(req,{db,user:null,disconnect:vi.fn()})
    const user=await identify(db,new Request(req.url,{headers:{cookie:result.headers.get('Set-Cookie')!}}))
    const info=await result.json() as {workspaces:{id:string}[]}
    return {user:user!,space:info.workspaces[0].id}
  }
  const author=await create(),other=(await create()).user
  const id=crypto.randomUUID()
  await db.run('INSERT INTO artifacts(id,project,title,kind,revision,updated) VALUES(?,?,?,?,?,?)',id,author.user.active,'Test','document',1,new Date().toISOString())
  const add=async(workspace:string|null,override:object=definition,who=author.user)=>{
    const result=await connectors(request('connections','POST',{action:override,workspace}),services,who)
    expect(result.status).toBe(201)
    return (await result.json() as {id:string}).id
  }
  const scope=(user:Identity|null,reader=false,canEdit=true):RequestScope=>({
    req:request((reader?'p/':'rooms/')+id+'/live/orders','POST',{input:{status:'all'},connection:'someone-else'}),
    services,user,id,reader,headers:new Headers(),meta:async()=>({canEdit} as Metadata),
  })
  const write=(connection:string,extra:object={})=>{
    project=composeNative({title:'看板',kind:'document',blocks:[{type:'callout',blocks:[{type:'paragraph',text:'数据'}]},
      {type:'live',id:'orders',connection,input:{status:'open'},view:'table',path:'data.items',fields:[{key:'name',label:'订单'},{key:'owner'}],...block,...extra}]})
  }
  const bind=(connection:string,audience:string,who=author.user)=>links({...scope(who),req:request('rooms/'+id+'/links','POST',{connection,audience})})
  const unbind=(connection:string)=>links({...scope(author.user),req:request('rooms/'+id+'/links/'+connection,'DELETE',{})},connection)
  const send=vi.fn(async(_url:string,_options:RequestInit)=>Response.json(answer))
  const read=async(user:Identity|null,reader=false,canEdit=true,data:object={input:{status:'all'}})=>{
    const current=scope(user,reader,canEdit)
    current.req=request((reader?'p/':'rooms/')+id+'/live/orders','POST',data)
    const response=await liveBlock(current,'orders',send)
    return {status:response.status,body:await response.json() as Record<string,any>}
  }
  return {db,author:author.user,space:author.space,other,services,request,id,add,write,bind,unbind,send,read,scope}
}

describe('live blocks',()=>{
  it('calls with the input written in the block and returns only what the block shows',async()=>{
    const {add,write,bind,send,read,author}=await setup()
    const id=await add(null)
    write(id)
    await bind(id,'personal')
    const {status,body}=await read(author)
    expect(status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toBe('https://example.org/orders?status=open')
    expect(body.shown).toEqual({view:'table',columns:[{key:'name',label:'订单'},{key:'owner',label:'owner'}],rows:[['甲','ann'],['乙',null]],total:2})
    expect(JSON.stringify(body)).not.toMatch(/do-not-show|hidden|a@example\.org/)
    expect(body).toMatchObject({source:'orders.list',label:'订单列表'})
    expect(body.audience).toBe('personal')
  })
  it('keeps a personal connection to its owner and offers only the owner a way to link it',async()=>{
    const {add,write,bind,send,read,author,other,space,db}=await setup()
    const id=await add(null)
    write(id)
    const unlinked=await read(author)
    expect(unlinked).toMatchObject({status:403,body:{error:'not_linked',fix:['personal']}})
    await db.run("INSERT INTO members VALUES(?,?,'edit')",space,other.id)
    expect((await read(other)).body.fix).toBeUndefined()
    await bind(id,'personal')
    expect((await bind(id,'personal',other)).status).toBe(403)
    for(const result of [await read(other),await read(null,true),await read(other,true)]) {
      expect(result).toMatchObject({status:403,body:{error:'forbidden'}})
      expect(result.body.source).toBeUndefined()
    }
    expect((await read(author,true)).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('follows the link audience for members, commenters and public readers, and stops when unlinked',async()=>{
    const {add,write,bind,unbind,send,read,author,other,space,db}=await setup()
    const id=await add(space)
    write(id)
    expect((await read(author)).body).toMatchObject({error:'not_linked',fix:['team','public']})
    await bind(id,'team')
    // A commenter who came by invite is not a member of the space.
    expect((await read(other,false,false)).body).toMatchObject({error:'forbidden',message:'草稿里的这份数据只给空间成员看。'})
    expect((await read(null,true)).status).toBe(403)
    await db.run("INSERT INTO members VALUES(?,?,'comment')",space,other.id)
    expect((await read(other,false,false)).status).toBe(200)
    expect((await read(other,true)).status).toBe(200)
    const reader=await read(null,true)
    expect(reader.status).toBe(403)
    await bind(id,'public')
    const open=await read(null,true)
    expect(open.status).toBe(200)
    expect(open.body.audience).toBeUndefined()
    expect(send).toHaveBeenCalledTimes(1)
    await unbind(id)
    expect((await read(null,true)).body.error).toBe('not_linked')
    expect((await read(author)).body.error).toBe('not_linked')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('runs a POST only after a person confirms it reads, and never runs a change',async()=>{
    const query={...action,name:'orders.search',method:'POST',url:'https://example.org/search',inputs:{status:'string'}}
    const {add,write,bind,send,read,author,space,services,request}=await setup(query)
    const id=await add(space)
    write(id)
    await bind(id,'team')
    expect((await read(author)).body.error).toBe('writes_data')
    const agent={...author,scope:space}
    expect((await connectors(request('connections/'+id,'PATCH',{reads:true}),services,agent)).status).toBe(403)
    expect(send).not.toHaveBeenCalled()
    expect((await connectors(request('connections/'+id,'PATCH',{reads:true}),services,author)).status).toBe(200)
    expect((await read(author)).status).toBe(200)
    expect(send.mock.calls[0][1].method).toBe('POST')
    const removal=await add(space,{...action,name:'orders.remove',method:'DELETE'})
    expect((await connectors(request('connections/'+removal,'PATCH',{reads:true}),services,author)).status).toBe(400)
    write(removal)
    await bind(removal,'team')
    expect((await read(author)).body.error).toBe('writes_data')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('shares one call between viewers without mixing connections or inputs',async()=>{
    const {add,write,bind,send,read,author,space}=await setup()
    const first=await add(space),second=await add(null,{...action,name:'mine.list',url:'https://example.net/orders?status={status}'})
    write(first)
    await bind(first,'team')
    const together=await Promise.all([read(author),read(author),read(author)])
    expect(together.map(result=>result.status)).toEqual([200,200,200])
    await read(author)
    // Asking to refresh right away still reuses an answer a few seconds old.
    await read(author,false,true,{fresh:true})
    expect(send).toHaveBeenCalledTimes(1)
    write(first,{input:{status:'closed'}})
    await read(author)
    expect(send).toHaveBeenCalledTimes(2)
    write(second)
    await bind(second,'personal')
    await read(author)
    expect(send).toHaveBeenCalledTimes(3)
    expect(send.mock.calls[2][0]).toContain('example.net')
  })
  it('tells apart a failing service, a slow one, a changed shape and changed inputs',async()=>{
    const {add,write,bind,send,read,author,space}=await setup()
    const id=await add(space)
    await bind(id,'team')
    write(id,{input:{status:'a'}})
    send.mockResolvedValueOnce(new Response('broken',{status:500}))
    expect((await read(author)).body).toMatchObject({error:'provider_error',message:'外部服务返回了错误，代码 500。'})
    write(id,{input:{status:'b'}})
    const clock=vi.spyOn(Date,'now')
    let now=1_000_000
    clock.mockImplementation(()=>now)
    send.mockImplementationOnce(async()=>{now+=9100;throw new DOMException('slow','TimeoutError')})
    expect((await read(author)).body.error).toBe('timeout')
    clock.mockRestore()
    write(id,{input:{status:'c'},path:'data.missing'})
    expect((await read(author)).body.error).toBe('shape')
    write(id,{input:{other:'d'}})
    expect((await read(author)).body.error).toBe('input_mismatch')
    write('00000000-0000-0000-0000-000000000000')
    expect((await read(author)).body.error).toBe('gone')
  })
})

describe('shaping an answer',()=>{
  it('finds the list most likely to be a table and suggests readable columns',()=>{
    const data={tags:['a','b'],result:{rows:[{node_id:'x',html_url:'https://example.org/'+'a'.repeat(90),title:'一',state:'open',comments:2,user:{login:'ann'}}]}}
    expect(lists(data)[0]).toMatchObject({path:'result.rows',records:true,length:1})
    expect(suggest(data)).toMatchObject({view:'table',path:'result.rows',fields:[{key:'node_id'},{key:'html_url'},{key:'title'},{key:'state'},{key:'comments'},{key:'user'}]})
    expect(at(data,'result.rows.0.user.login')).toBe('ann')
    expect(at(data,'result.constructor')).toBeUndefined()
  })
  it('draws time forward and reports what cannot be drawn',()=>{
    const rows=[{date:'2026-12-02',orders:'1,200',note:'b'},{date:'2026-12-01',orders:900,note:'a'}]
    expect(shape(rows,{view:'line'})).toEqual({view:'line',x:['12-01','12-02'],series:[{name:'orders',values:[900,1200]}],total:2,dates:true})
    expect(shape([{name:'a'}],{view:'bar'})).toHaveProperty('problem')
    expect(shape({items:rows},{view:'value',path:'items'})).toEqual({view:'value',value:2,label:'条数'})
    expect(shape(rows,{view:'table',fields:[{key:'gone'}]})).toHaveProperty('problem')
  })
  it('opens the envelope of a remote tool and treats only reads as repeatable',()=>{
    expect(unwrap({content:[{type:'text',text:'{"items":[1]}'}]},'MCP')).toEqual({items:[1]})
    expect(unwrap({content:[{type:'text',text:'plain'}]},'MCP')).toBe('plain')
    expect(unwrap({content:[]},'GET')).toEqual({content:[]})
    expect([readiness(),readiness('POST'),readiness('MCP',true),readiness('DELETE',true)]).toEqual(['yes','confirm','yes','never'])
  })
})

const origin=process.env.ROOM_TEST_URL
async function person() {
  let cookie=''
  const call=async(path:string,method='GET',data?:unknown,headers:Record<string,string>={})=>{
    const response=await fetch(origin+path,{method,body:data===undefined?undefined:JSON.stringify(data),
      headers:{'Content-Type':'application/json',...cookie&&{Cookie:cookie},...headers}})
    cookie=response.headers.get('Set-Cookie')?.split(';')[0]??cookie
    return {status:response.status,body:await response.json() as Record<string,any>}
  }
  const session=(await call('/api/session','POST',{})).body
  return {call,space:session.workspaces[0].id as string,session}
}

// Every case here is decided before the service would be called, so nothing leaves the machine.
describe.skipIf(!origin)('live blocks on a running Worker',()=>{
  it('serves the route to members and readers by their own permission, and to their agents',async()=>{
    const author=await person(),member=await person(),stranger=await person()
    const invite=await author.call('/api/workspaces/'+author.space+'/invitations','POST',{role:'comment'})
    expect((await member.call('/api/session/join','POST',{code:invite.body.code})).status).toBe(200)
    const operation=(await author.call('/api/connections','POST',{workspace:author.space,action:{
      name:'orders.remove',description:'删除订单',method:'DELETE',url:'https://example.org/orders/{id}',inputs:{id:'string'},fields:[],
    }})).body.id as string
    const made=await author.call('/api/compose','POST',{title:'看板',kind:'document',blocks:[
      {type:'live',id:'orders',connection:operation,input:{id:'1'},view:'table'},
    ]})
    expect(made.status).toBe(201)
    const draft='/api/rooms/'+made.body.id+'/live/orders',open='/api/p/'+made.body.id+'/live/orders'
    expect((await author.call(draft,'POST',{})).body).toMatchObject({error:'not_linked',fix:['team','public']})
    expect((await author.call(open,'POST',{})).status).toBe(404)
    expect((await author.call('/api/rooms/'+made.body.id+'/live/absent','POST',{})).status).toBe(404)
    await author.call('/api/rooms/'+made.body.id+'/links','POST',{connection:operation,audience:'team'})
    expect((await member.call(draft,'POST',{})).body.error).toBe('writes_data')
    expect((await stranger.call(draft,'POST',{})).status).toBe(403)
    expect((await author.call('/api/rooms/'+made.body.id+'/publish','POST',{revision:made.body.revision})).status).toBe(200)
    expect((await stranger.call(open,'POST',{input:{id:'2'}})).body).toMatchObject({error:'forbidden',message:'这份数据只给空间成员看。'})

    const token=(await author.call('/api/workspaces/'+author.space+'/tokens','POST',{name:'助手'})).body.token as string
    const tool=async(name:string,args:object)=>(await author.call('/mcp','POST',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},
      {Authorization:'Bearer '+token,Accept:'application/json, text/event-stream'})).body.result.structuredContent
    expect((await tool('list_connections',{room:made.body.id})).connections).toMatchObject([{id:operation,live:'never',linked:'team'}])
    expect((await tool('read_live',{room:made.body.id})).blocks).toMatchObject([{id:'orders',problem:'writes_data'}])
  })
})
