import { Hono } from 'hono'
import { account } from './account'
import { actorEndpoint } from './actor'
import { compose, composition } from './compose'
import { upload, download, runBundle, copyBundle } from './bundle'
import { connectors, links, invoke as callConnection } from './connections'
import { packageLimits } from './archive'
import type { Metadata } from './platform'
import { forbidden, invalid, json, missing, payload, readBytes, tooLarge, unavailable } from './http'
import { identify, preparePreview } from './identity'
import { creation, disconnect, forward, makeRoom, scopeFor, clone } from './meta'
import { recordLimits } from './records'
import type { Services } from './services'

const allowed=new Set(['','publish','unpublish','history','restore','comments','invite','live','collab','data','changes','mcp'])
const shell=/^\/(?:room\/[\w-]+|p\/[\w-]+|index\.html)?$/
const contentSecurity=[
  "default-src 'self'", "frame-src data: blob:", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'",
  "script-src 'self' 'unsafe-inline' data: blob:", "style-src 'self' 'unsafe-inline' data:",
  "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'", "media-src data: blob:",
].join('; ')

async function serve(req:Request,services:Services) {
  const url=new URL(req.url)
  if(req.method!=='GET'&&req.method!=='HEAD') return missing()
  if(!shell.test(url.pathname)) return services.assets(req)
  const result=await services.assets(new Request(new URL('/index.html',url),{method:req.method}))
  const response=new Response(result.body,result)
  response.headers.set('Content-Security-Policy',contentSecurity)
  response.headers.set('Referrer-Policy','no-referrer')
  response.headers.set('Link','</llms.txt>; rel="alternate"; type="text/plain"')
  if(url.pathname!=='/') response.headers.set('X-Robots-Tag','noindex, nofollow')
  response.headers.set('X-Content-Type-Options','nosniff')
  response.headers.set('Cache-Control','no-cache, no-transform')
  response.headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()')
  return response
}

function isNative(bytes:Uint8Array) {
  try {
    const data=JSON.parse(new TextDecoder().decode(bytes))
    const kind=(data.draft??data.composition??data).kind
    return kind==='document'||kind==='board'
  } catch {return false}
}

async function handle(input:Request,services:Services):Promise<Response> {
  const url=new URL(input.url), path=url.pathname
  if(!path.startsWith('/api/')&&path!=='/mcp') return serve(input,services)
  const origin=input.headers.get('Origin')
  if(origin&&origin!==url.origin) return forbidden()
  const callback=input.method==='GET'&&/^\/api\/connections\/oauth\/[a-z][a-z0-9-]{0,39}\/callback$/.test(path)
  if(input.headers.get('Sec-Fetch-Site')==='cross-site'&&!callback) return forbidden()
  const isZip=path==='/api/bundles'||/^\/api\/rooms\/[\w-]+\/bundle$/.test(path)
  const limit=isZip?4*1024*1024:1024*1024
  if(Number(input.headers.get('Content-Length'))>limit) return tooLarge()
  const bytes=await readBytes(input.body,limit)
  if(!bytes||(!isZip&&path!=='/mcp'&&bytes.length>128*1024&&!isNative(bytes))) return tooLarge()
  const req=input.body?new Request(input.url,{method:input.method,headers:input.headers,body:bytes}):input
  const method=req.method
  if(path==='/mcp'&&services.mcp) return services.mcp(req,r=>handle(r,services))
  if(path==='/api/sdk'&&method==='GET') {
    return json({version:1,guide:'/llms.txt',module:'/sdk.js',declarations:'/inkflow.d.ts',schema:'/inkflow.schema.json',
      limits:{files:32,bytes:96*1024,nativeBytes:768*1024,...recordLimits},
      connections:services.registry.describe(),mcp:services.mcp?'/mcp':null,
      bundles:services.storage?packageLimits:null,server:!!services.runtime})
  }
  if(path==='/api/health'&&method==='GET') return json({ok:true,version:1})
  if(path==='/api/preview/invoke'&&method==='POST') {
    const {name,input}=await payload(req)
    return typeof name==='string'?services.registry.invoke(name,input):invalid()
  }
  const user=services.db?await identify(services.db,req):null
  if(/^\/api\/connections\/oauth(?:\/[a-z][a-z0-9-]{0,39}(?:\/callback)?)?$/.test(path)) return connectors(req,services,user)
  if(path==='/api/compose'&&method==='POST') return compose(req,services,user)
  if(/^\/api\/connections(?:\/[\w-]+(?:\/(?:activity|invoke))?)?$/.test(path)) return connectors(req,services,user)
  if(path==='/api/bundles'&&method==='POST') return upload(req,services,user,bytes)
  if(path==='/api/rooms'&&method==='POST') {
    const permit=await creation(req,services,user)
    if(!permit) return forbidden()
    const data=await payload(req)
    if(data.kind==='bundle') return invalid()
    return makeRoom(req,services,permit,crypto.randomUUID(),data)
  }
  if(services.db&&(/^\/api\/(session|workspaces|projects)(?:\/|$)/.test(path)||path==='/api/rooms'&&method==='GET')) {
    return account(req,{db:services.db,user,disconnect:(space,person)=>disconnect(services,space,person)})
  }
  const match=/^\/api\/(rooms|p)\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})(?:\/([a-z]+)(?:\/([\w-]{1,96}))?)?$/.exec(path)
  if(!match) return missing()
  const [,group,id,route='',child]=match
  const reader=group==='p'
  if(!route&&method!=='GET'&&(reader||method!=='PUT')) return missing()
  if(reader&&!['','data','changes','invoke','bundle','run','links','actor'].includes(route)) return missing()
  const scope=await scopeFor(req,services,user,id,reader)
  if(route==='actor'&&!child&&method==='POST') return actorEndpoint(scope)
  if(route==='browser'&&!reader&&!child&&method==='POST'&&services.db) return preparePreview(services.db,user,req,id)
  if(route==='composition'&&!reader&&!child&&(method==='GET'||method==='PUT')) return composition(scope)
  if(route==='composition'&&!reader&&!child&&method==='PATCH') return forward(scope,'save',bytes)
  if(route==='clone'&&!child&&method==='POST') return clone(scope,copyBundle)
  if(route==='bundle'&&!child) {
    if(method==='GET') return download(scope)
    if(!reader&&method==='PUT') return upload(req,services,user,bytes,scope)
    return missing()
  }
  if(route==='links') return links(scope,child)
  const invoke=(state:Metadata,name:string,input:unknown)=>callConnection(scope,state,name,input)
  if(route==='run'&&!child&&method==='POST') return runBundle(scope,(state,name,input)=>callConnection(scope,state,name,input,undefined,true))
  if(route==='invoke'&&!child&&method==='POST') {
    const {name,input}=await payload(req)
    const state=await scope.meta()
    if(!state||reader&&!state.publishedRevision) return missing()
    if(!reader&&!state.canEdit) return forbidden()
    return typeof name==='string'?invoke(state,name,input):invalid()
  }
  if(!allowed.has(route)) return missing()
  if(!route&&method==='PUT') {
    const {draft}=await payload(req)
    if((draft as {kind?:string})?.kind==='bundle') {
      const head=await scope.meta()
      if(!head?.canEdit) return forbidden()
      const file=(draft as {files?:Record<string,string>}).files?.['inkflow.bundle.json']
      if(!head.draftBundle||file!==JSON.stringify(head.draftBundle)) return invalid()
    }
  }
  return forward(scope,route||(method==='GET'?'read':'save'),bytes)
}

export function createGateway<E extends object>(provide:(env:E)=>Services) {
  const app=new Hono<{Bindings:E}>()
  app.all('*',c=>handle(c.req.raw,provide(c.env)))
  app.onError((error)=>{
    console.error('Request processing failed',error.name)
    return unavailable()
  })
  return app
}
