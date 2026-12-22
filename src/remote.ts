import { object, readBytes } from './http'

export type Sender = (url:string, options:RequestInit)=>Promise<Response>
// Workers can return a redirect without following it. The response checks reject every 3xx.
export const sendRequest:Sender=(url,options)=>fetch(url,{...options,redirect:'manual'})
const maxResponse=512*1024
// A large service describes hundreds of tools, each with its inputs.
const maxList=2*1024*1024, maxTools=300
/** A service that answered with a refusal. `challenge` says where to sign in. */
export class Refused extends Error {
  constructor(readonly status:number, readonly challenge:string) { super('Refused') }
}
export async function responseBody(response:Response,limit=maxResponse) {
  if(!response.ok) throw Error('Unavailable')
  if(response.status===204) return {ok:true}
  const raw=await readBytes(response.body,limit)
  if(!raw) throw Error('Limit exceeded')
  return JSON.parse(new TextDecoder().decode(raw))
}

async function message(response:Response,id:number,limit:number) {
  if(!response.headers.get('Content-Type')?.includes('text/event-stream')) return responseBody(response,limit)
  const reader=response.body?.getReader()
  if(!reader) throw Error('Missing data')
  const decoder=new TextDecoder()
  let pending='', size=0
  try {
    while(size<limit) {
      const chunk=await reader.read()
      if(chunk.done) break
      size+=chunk.value.length
      pending+=decoder.decode(chunk.value,{stream:true})
      const frames=pending.split(/\r?\n\r?\n/)
      pending=frames.pop()!
      for(const frame of frames) {
        const data=frame.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n')
        if(!data) continue
        const reply=JSON.parse(data)
        if(reply.id===id) return reply
      }
    }
    throw Error('No result')
  } finally {void reader.cancel().catch(()=>{})}
}

// A short-lived session is bound to this request only. A different caller never inherits it.
export async function remoteMcp(url:string,credential:Headers,tool?:string,input:unknown={},send:Sender=sendRequest) {
  const headers=new Headers(credential)
  headers.set('Content-Type','application/json')
  headers.set('Accept','application/json, text/event-stream')
  const signal=AbortSignal.timeout(10000)
  let calls=0
  const request=async(method:string,params:unknown,id?:number)=>{
    const response=await send(url,{method:'POST',headers:new Headers(headers),redirect:'error',signal,
      body:JSON.stringify({jsonrpc:'2.0',method,params,id})})
    if(!response.ok) {
      void response.body?.cancel().catch(()=>{})
      throw new Refused(response.status,response.headers.get('WWW-Authenticate')??'')
    }
    if(id===undefined) { void response.body?.cancel().catch(()=>{}); return }
    const reply=await message(response,id,method==='tools/list'?maxList:maxResponse)
    if(!object(reply)||reply.id!==id||!object(reply.result)||reply.error||reply.result.isError) throw Error('Invalid response')
    const session=response.headers.get('mcp-session-id')
    if(id===1&&session) headers.set('mcp-session-id',session)
    return reply.result
  }
  try {
    const init=await request('initialize',{
      protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'inkflow',version:'1.0'},
    },++calls)
    const protocol=init?.protocolVersion
    if(typeof protocol!=='string'||!['2025-03-26','2025-06-18','2025-11-25'].includes(protocol)) throw Error('Incompatible protocol')
    headers.set('MCP-Protocol-Version',protocol)
    await request('notifications/initialized',{})
    if(tool) return await request('tools/call',{name:tool,arguments:input},++calls)
    // The list comes in pages. A service that never ends them is cut off.
    const tools:unknown[]=[]
    let cursor:unknown
    for(let page=0;page<10&&tools.length<maxTools;page++) {
      const result=await request('tools/list',cursor?{cursor}:{},++calls)
      if(!Array.isArray(result?.tools)) throw Error('Invalid response')
      tools.push(...result.tools)
      cursor=result.nextCursor
      if(typeof cursor!=='string'||!cursor) break
    }
    return {tools:tools.slice(0,maxTools),serverInfo:init?.serverInfo as unknown}
  } finally {
    if(headers.has('mcp-session-id')&&!signal.aborted) {
      await send(url,{method:'DELETE',headers,redirect:'error',signal}).catch(()=>{})
    }
  }
}
