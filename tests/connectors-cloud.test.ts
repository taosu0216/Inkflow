import { describe,it,expect } from 'vitest'

const origin=process.env.ROOM_TEST_URL!
const enabled=origin&&process.env.INKFLOW_REMOTE_TEST==='1'
describe.skipIf(!enabled)('public cloud connectors',()=>{
  async function client(){
    const result=await fetch(new URL('/api/session',origin),{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
    const cookie=result.headers.get('Set-Cookie')!.split(';')[0]
    const space=(await result.json() as any).workspaces[0].id
    const request=async(path:string,method='GET',payload?:unknown,anonymous=false)=>{
      const headers=new Headers({'Content-Type':'application/json'})
      if(!anonymous)headers.set('Cookie',cookie)
      return fetch(new URL('/api/'+path,origin),{method,headers,body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(22000)})
    }
    return {request,space}
  }
  it('makes an externally echoed write through a team grant, then withdraws its reader access',async()=>{
    const {request,space}=await client()
    const name='receipt.store'
    const command={name,description:'Echo a test receipt',method:'POST',inputs:{amount:'number'},fields:['json'],url:'https://postman-echo.com/post'}
    const created=await request('connections','POST',{workspace:space,action:command})
    expect(created.status).toBe(201)
    const connection=(await created.json() as any).id
    const project={title:'Receipt test',kind:'html',files:{'index.html':'<p>Test receipt</p>','inkflow.json':JSON.stringify({connections:[name]})}}
    const {id}=await (await request('rooms','POST',project)).json() as any
    const room='rooms/'+id
    try {
      expect((await request(room+'/links','POST',{connection,audience:'team'})).status).toBe(201)
      const input={name,input:{amount:27}}
      const result=await request(room+'/invoke','POST',input)
      expect(result.status).toBe(200)
      expect(await result.json()).toEqual({json:{amount:27}})
      expect((await request(room+'/publish','POST',{revision:1})).ok).toBe(true)
      const reader='p/'+id+'/invoke'
      expect((await request(reader,'POST',input,true)).status).toBe(403)
      expect((await request(room+'/links','POST',{connection,audience:'public'})).ok).toBe(true)
      expect(await (await request(reader,'POST',input,true)).json()).toEqual({json:{amount:27}})
      await request(room+'/links/'+connection,'DELETE')
      expect((await request(reader,'POST',input,true)).status).toBe(403)
    }finally{
      await request(room+'/unpublish','POST',{revision:1})
      await request('connections/'+connection,'DELETE')
    }
  },90000)
  it('discovers a real remote MCP service and calls a listed public documentation tool',async()=>{
    const {request}=await client()
    const url='https://docs.mcp.cloudflare.com/mcp'
    const response=await request('connections/discover','POST',{url})
    expect(response.status).toBe(200)
    const {tools}=await response.json() as any
    const search=tools.find((x:any)=>x.name==='search_cloudflare_documentation')
    expect(search).toBeDefined()
    const command={name:'cloud.search',description:'Documentation',method:'MCP',url,tool:search.name,inputs:{query:'string'},fields:['content']}
    const result=await request('connections','POST',{action:command})
    const {id}=await result.json() as any
    try{
      const data=await request('connections/'+id+'/invoke','POST',{input:{query:'Durable Objects SQLite storage'}})
      expect(data.status).toBe(200)
      const content=await data.json() as any
      expect(content.content.length).toBeGreaterThan(0)
    }finally{await request('connections/'+id,'DELETE')}
  },65000)
})
