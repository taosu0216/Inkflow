import { describe, expect, it, vi, afterEach } from 'vitest'
import { createGateway } from '../src/gateway'
import { createRegistry } from '../src/connectors'
import { digest, randomCode } from '../src/http'
import type { Services } from '../src/services'
import { memoryDatabase } from './memory-db'

const origin='https://studio.example.org'
const provider={
  id:'records',label:'Records',origin,clientId:'app',clientSecret:randomCode(),scopes:['read','write'],
  authorizationUrl:'https://login.example.org/authorize?access_type=offline',tokenUrl:'https://login.example.org/token',
  revokeUrl:'https://login.example.org/revoke',resource:'https://api.example.org/v1/',issuer:'https://login.example.org',
}
const definition={
  name:'records.change',url:provider.resource+'things/{id}',description:'Change a value',method:'PATCH',
  inputs:{id:'string',amount:'number'},fields:['amount'],
}
const actionInput={input:{id:'a',amount:7}}
const demoPath='/api/connections/oauth/records'
const callback=demoPath+'/callback'
const crossSite={'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'}
const opaque=(value:string)=>digest(value).then(v=>v.replaceAll('+','-').replaceAll('/','_').replaceAll('=',''))
const json=async(res:Response)=>await res.json() as any

async function host(configured=true) {
  const db=memoryDatabase(),cipher=randomCode()
  const services:Services={registry:createRegistry([]),db,cipher,rooms:{dispatch:vi.fn()},assets:vi.fn(),
    oauth:configured?JSON.stringify([provider,{...provider,id:'alternate'}]):undefined}
  const app=createGateway(()=>services)
  const create=async()=>{
    const login=await app.request(origin+'/api/session',{method:'POST',body:'{}'})
    const cookie=login.headers.get('Set-Cookie')!.split(';')[0]
    const profile=await json(login)
    const request=(path:string,method='GET',data?:unknown,extra:Record<string,string>={})=>Promise.resolve(app.request(origin+path,{
      method,body:JSON.stringify(data),headers:{cookie,'Content-Type':'application/json',...extra},
    }))
    return {id:profile.user.id,space:profile.workspaces[0].id,request}
  }
  const me=await create(),other=await create()
  const authorize=async()=>{
    const launch=await me.request(demoPath,'POST',{})
    expect(launch.status).toBe(200)
    const url=new URL((await json(launch)).url)
    const state=url.searchParams.get('state')!
    return {url,link:callback+'?state='+state+'&code=approved',state}
  }
  const add=async(team=false)=>{
    const response=await me.request('/api/connections','POST',{oauth:provider.id,action:definition,workspace:team?me.space:null})
    expect(response.status).toBe(201)
    return '/api/connections/'+(await json(response)).id
  }
  return {db,services,other,me,authorize,add}
}

function external() {
  const access=randomCode(),refresh=randomCode(),rotated=randomCode()
  const token=(access_token=access,refresh_token=refresh)=>Response.json({access_token,refresh_token,token_type:'Bearer',expires_in:3600})
  const send=vi.fn(async(url:string,init:RequestInit)=>{
    if(url===provider.tokenUrl) return token()
    if(url===provider.revokeUrl) return new Response('',{status:200})
    if(url===provider.resource+'things/a') return Response.json({amount:7,extra:'not shared'})
    throw Error('No matching test service')
  })
  vi.stubGlobal('fetch',send)
  return {send,access,refresh,rotated,token}
}
afterEach(()=>vi.unstubAllGlobals())

describe('OAuth cloud connections',()=>{
  it('keeps unconfigured installs usable and refuses to create actions from unknown accounts',async()=>{
    const {me}=await host(false)
    const {send}=external()
    expect(await json(await me.request('/api/connections/oauth'))).toEqual({providers:[]})
    expect((await me.request(demoPath,'POST')).status).toBe(404)
    expect((await me.request('/api/connections','POST',{oauth:provider.id,action:definition})).status).toBe(403)
    expect((await me.request('/api/connections','POST',{action:definition})).status).toBe(201)
    expect(send).not.toHaveBeenCalled()
  })
  it('binds one S256 authorization to its browser and callback, encrypts tokens and reuses one grant for selected operations',async()=>{
    const {db,me,other,authorize,add}=await host()
    const {send,refresh,access}=external()
    const {url,state,link}=await authorize()
    expect(url.origin).toBe('https://login.example.org')
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('redirect_uri')).toBe(origin+callback)
    expect(url.searchParams.get('scope')).toBe('read write')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.href).not.toContain(provider.clientSecret)
    expect((await other.request(link,'GET',undefined,crossSite)).status).toBe(403)
    expect((await me.request(link.replace('/records/','/alternate/'),'GET',undefined,crossSite)).status).toBe(403)
    expect((await me.request(link,'POST',{},crossSite)).status).toBe(403)
    expect(send).not.toHaveBeenCalled()
    const pending=JSON.stringify(await db.all('SELECT * FROM oauth_pending'))
    const result=await me.request(link,'GET',undefined,crossSite)
    expect(result.status).toBe(200)
    expect(result.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect((await me.request(link,'GET',undefined,crossSite)).status).toBe(403)
    expect(send).toHaveBeenCalledTimes(1)
    const [target,init]=send.mock.calls[0]
    expect(target).toBe(provider.tokenUrl)
    expect(init.redirect).toBe('manual')
    const body=new URLSearchParams(String(init.body))
    expect(body.get('grant_type')).toBe('authorization_code')
    expect(body.get('code')).toBe('approved')
    expect(body.get('redirect_uri')).toBe(origin+callback)
    const verifier=body.get('code_verifier')!
    expect(await opaque(verifier)).toBe(url.searchParams.get('code_challenge'))
    expect(pending).not.toContain(verifier)
    expect(pending).not.toContain(state)
    const oauth=await json(await me.request('/api/connections/oauth'))
    expect(oauth.providers[0]).toMatchObject({connected:true,id:'records',resource:provider.resource})
    expect((await json(await other.request('/api/connections/oauth'))).providers[0].connected).toBe(false)
    const personal=await add(),team=await add(true)
    const stored=await db.all('SELECT * FROM oauth_grants')
    const listed=await json(await me.request('/api/connections?workspace='+me.space))
    const visible=JSON.stringify([oauth,listed,stored,await result.text()])
    for(const secret of [access,refresh,provider.clientSecret,verifier]) expect(visible).not.toContain(secret)
    expect((await other.request(personal+'/invoke','POST',actionInput)).status).toBe(404)
    expect((await other.request(team+'/invoke','POST',actionInput)).status).toBe(404)
    expect((await me.request(team,'PATCH',{token:randomCode()})).ok).toBe(false)
    await db.run("INSERT INTO members VALUES(?,?,'edit')",me.space,other.id)
    expect(await json(await other.request(team+'/invoke','POST',actionInput))).toEqual({amount:7})
    expect(new Headers(send.mock.calls.at(-1)![1].headers).get('Authorization')).toBe('Bearer '+access)
    expect((await other.request(demoPath,'DELETE')).status).toBe(404)
    expect((await me.request(demoPath,'DELETE')).ok).toBe(true)
    expect(send.mock.calls.some(([url,opts])=>url===provider.revokeUrl&&new URLSearchParams(String(opts.body)).get('token')===refresh)).toBe(true)
    for(const path of [team,personal]) expect((await me.request(path+'/invoke','POST',actionInput)).status).toBe(404)
  })
})

describe('OAuth grant lifecycle',()=>{
  it('clears rejected, replaced and expired challenges without exchanging a code',async()=>{
    const {authorize,me,db}=await host()
    const {send}=external()
    const first=await authorize(),second=await authorize()
    expect((await me.request(first.link)).status).toBe(403)
    expect((await me.request(second.link+'&error=access_denied')).status).toBe(400)
    expect((await me.request(second.link)).status).toBe(403)
    const wrong=await authorize()
    expect((await me.request(wrong.link+'&iss=https://other.example.org')).status).toBe(403)
    const timeout=await authorize()
    await db.run('UPDATE oauth_pending SET expires=0')
    expect((await me.request(timeout.link)).status).toBe(403)
    expect(send).not.toHaveBeenCalled()
    expect(await db.all('SELECT id FROM oauth_grants')).toEqual([])
  })

  it('requires an approved resource, a matching grant owner and a stable client configuration',async()=>{
    const {authorize,me,other,services,add}=await host()
    const {send}=external()
    expect((await me.request((await authorize()).link)).status).toBe(200)
    for(const url of ['https://different.example.org/v1/things','https://api.example.org/v12/things']) {
      const action={...definition,url}
      expect((await me.request('/api/connections','POST',{action,oauth:provider.id})).status).toBe(403)
      expect((await me.request('/api/connections/discover','POST',{url,oauth:provider.id})).status).toBe(403)
    }
    expect((await other.request('/api/connections','POST',{action:definition,oauth:provider.id})).status).toBe(403)
    expect((await me.request('/api/connections','POST',{action:{...definition,token:'manual'},oauth:provider.id})).status).toBe(400)
    const action=await add()
    services.oauth=JSON.stringify([{...provider,clientId:'different'}])
    expect((await me.request(action+'/invoke','POST',actionInput)).status).toBe(401)
    expect(send).toHaveBeenCalledTimes(1)
    expect(await json(await me.request(demoPath,'DELETE'))).toEqual({revoked:true,remote:false})
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('serializes a rotating refresh token and never resends a write rejected by the service',async()=>{
    const {authorize,me,db,add}=await host()
    const {token,send,refresh,rotated}=external()
    expect((await me.request((await authorize()).link)).status).toBe(200)
    const action=await add()
    await db.run('UPDATE oauth_grants SET expires=0')
    const started=Promise.withResolvers<void>(),next=Promise.withResolvers<Response>()
    send.mockImplementationOnce(async()=>{started.resolve();return next.promise})
    const save=()=>me.request(action+'/invoke','POST',actionInput)
    const first=save()
    await started.promise
    const second=save()
    const newAccess=randomCode()
    next.resolve(token(newAccess,rotated))
    expect((await first).status).toBe(200)
    expect((await second).status).toBe(200)
    expect(send.mock.calls.filter(([target])=>target===provider.tokenUrl)).toHaveLength(2)
    expect(new URLSearchParams(String(send.mock.calls[1][1].body)).get('refresh_token')).toBe(refresh)
    for(const [,opts] of send.mock.calls.slice(2)) expect(new Headers(opts.headers).get('Authorization')).toBe('Bearer '+newAccess)
    send.mockResolvedValueOnce(new Response(null,{status:401}))
    expect((await save()).status).toBe(401)
    expect(send).toHaveBeenCalledTimes(5)
    send.mockResolvedValueOnce(Response.json({error:'invalid_grant'},{status:400}))
    expect((await save()).status).toBe(401)
    expect(new URLSearchParams(String(send.mock.calls.at(-1)![1].body)).get('refresh_token')).toBe(rotated)
    expect((await save()).status).toBe(401)
    expect(send).toHaveBeenCalledTimes(6)
    expect((await json(await me.request('/api/connections/oauth'))).providers[0].expired).toBe(true)
  })

  it('does not restore a revoked grant or deliver a pending write when renewal finishes late',async()=>{
    const {authorize,me,db,add}=await host()
    const {token,send}=external()
    expect((await me.request((await authorize()).link)).ok).toBe(true)
    const action=await add()
    await db.run('UPDATE oauth_grants SET expires=0')
    const started=Promise.withResolvers<void>(),next=Promise.withResolvers<Response>()
    send.mockImplementationOnce(async()=>{started.resolve();return next.promise})
    const pending=me.request(action+'/invoke','POST',actionInput)
    await started.promise
    send.mockRejectedValueOnce(Error('unavailable'))
    expect(await json(await me.request(demoPath,'DELETE'))).toEqual({revoked:true,remote:false})
    next.resolve(token())
    expect((await pending).status).toBe(403)
    expect(send.mock.calls.some(([url])=>url.startsWith(provider.resource))).toBe(false)
    expect(await db.all('SELECT id FROM oauth_grants')).toEqual([])
  })

  it('uses the registered resource for an OAuth protected MCP service and does not share its grant with an Agent',async()=>{
    const {me,services,authorize,db}=await host()
    const {send,access,token}=external()
    services.oauth=JSON.stringify([{...provider,clientSecret:undefined,resourceIndicator:true}])
    const {url,link}=await authorize()
    expect(url.searchParams.get('resource')).toBe(provider.resource)
    expect((await me.request(link)).ok).toBe(true)
    const [,exchange]=send.mock.calls[0]
    expect(new URLSearchParams(String(exchange.body)).get('resource')).toBe(provider.resource)
    expect(new Headers(exchange.headers).has('Authorization')).toBe(false)
    send.mockImplementation(async(url,init)=>{
      if(url===provider.tokenUrl) return token()
      const {method,id}=JSON.parse(String(init.body))
      if(method==='initialize') return Response.json({id,result:{protocolVersion:'2025-11-25'}})
      if(method==='notifications/initialized') return new Response(null,{status:202})
      return Response.json({id,result:{tools:[{name:'query',inputSchema:{type:'object'}}]}})
    })
    const payload={url:provider.resource+'mcp',oauth:provider.id}
    const discovery=await json(await me.request('/api/connections/discover','POST',payload))
    expect(discovery.tools[0].name).toBe('query')
    for(const [,opts] of send.mock.calls.slice(1)) expect(new Headers(opts.headers).get('Authorization')).toBe('Bearer '+access)
    const agent='ink_'+randomCode()
    await db.run("INSERT INTO passes(id,digest,person,workspace,purpose,label,expires) VALUES(?,?,?,?,'agent','tester',unixepoch()+60)",
      crypto.randomUUID(),await digest(agent),me.id,me.space)
    const agentHeaders={Authorization:'Bearer '+agent}
    expect((await me.request('/api/connections/discover','POST',payload,agentHeaders)).status).toBe(403)
    expect((await me.request('/api/connections','POST',{workspace:me.space,oauth:provider.id,action:definition},agentHeaders)).status).toBe(403)
    expect((await me.request(demoPath,'DELETE',undefined,agentHeaders)).status).toBe(403)
    expect((await me.request('/api/connections/oauth','GET',undefined,agentHeaders)).status).toBe(403)
  })
})

describe('credential filtering',()=>{
  it('withholds reflected authorization data while preserving safe projected fields',async()=>{
    const {me,authorize}=await host()
    const {access,send}=external()
    expect((await me.request((await authorize()).link)).ok).toBe(true)
    const invoke=async(fields:string[])=>{
      const action={...definition,name:'items.'+fields.length,fields}
      const id=(await json(await me.request('/api/connections','POST',{oauth:provider.id,action}))).id
      send.mockResolvedValueOnce(Response.json({amount:7,details:{headers:{authorization:'Bearer '+access}}}))
      return me.request('/api/connections/'+id+'/invoke','POST',actionInput)
    }
    const raw=await invoke([])
    expect(raw.status).toBe(502)
    expect(await raw.text()).not.toContain(access)
    expect(await json(await invoke(['amount']))).toEqual({amount:7})
  })
})
