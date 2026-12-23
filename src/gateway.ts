import { Hono } from 'hono'
import cli from '../packages/cli/package.json'
import { account } from './account'
import { assets, assetLimits } from './assets'
import { people } from './mentions'
import { actorEndpoint } from './actor'
import { compose, composition } from './compose'
import { upload, download, runBundle, copyBundle } from './bundle'
import { connectors, links, liveBlock, invoke as callConnection } from './connections'
import { clientDocument } from './connect/discover'
import { panel } from './connect/panel'
import { packageLimits } from './archive'
import type { Metadata } from './platform'
import { forbidden, gone, invalid, json, missing, payload, readBytes, tooLarge, unavailable } from './http'
import { preparePreview } from './identity'
import { throttle } from './limits'
import { googleCallback, login as signIn } from './login'
import { identify, withCookies } from './session'
import { invitations } from './spaces'
import { agentLogin, oauthMetadata, oauthServer } from './oauth-agent'
import { creation, disconnect, forward, makeRoom, scopeFor, clone, move } from './meta'
import { Gone } from './errors'
import { remove } from './trash'
import { discovery, draftPage, editorPage, fill, homePage, mainAddress, pageLinks } from './mcp/discovery'
import { readable } from './mcp/readable'
import { parseProject } from './domain'
import { recordLimits } from './records'
import type { Services } from './services'
import type { Identity } from './identity'

const allowed=new Set(['','publish','unpublish','history','restore','comments','feedback','invite','live','collab','data','changes','mcp'])
const shell=/^\/(?:room\/[\w-]+|p\/[\w-]+|index\.html|new)?$/
const contentSecurity=[
  "default-src 'self'", "frame-src data: blob:", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'",
  "script-src 'self' 'unsafe-inline' data: blob:", "style-src 'self' 'unsafe-inline' data:",
  "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'", "media-src 'self' data: blob:",
].join('; ')

const markdownPage=(text:string,canonical:string,index=true)=>new Response(text,{headers:{
  'Content-Type':'text/markdown; charset=utf-8','Cache-Control':'no-cache','Vary':'Accept','X-Content-Type-Options':'nosniff',
  'Link':'<'+canonical+'>; rel="canonical"',...(index?{}:{'X-Robots-Tag':'noindex, nofollow'}),
}})

async function docs(req:Request,services:Services,name:string) {
  const file=(path:string)=>services.assets(new Request(new URL(path,req.url),{method:req.method}))
  if(name.endsWith('.md')||/\btext\/markdown\b/.test(req.headers.get('Accept')??'')) {
    const page=name.replace(/\.md$/,'')||'index'
    const result=await file('/docs/'+page+'.md')
    return result.ok?markdownPage(await result.text(),new URL('/docs'+(page==='index'?'':'/'+page),req.url).href):missing()
  }
  const result=await file('/docs/'+(name||'index')+'.html')
  if(!result.ok) return missing()
  // Static docs are built without a host. Crawlers and link previews want absolute addresses.
  const origin=mainAddress(new URL(req.url).origin)
  const source=await result.text()
  const split=source.indexOf('</head>')
  const head=(split<0?source:source.slice(0,split))
    .replace(/(<link rel="canonical" href=")(\/[^"]*)/g, '$1'+origin+'$2')
    .replace(/(<meta property="og:(?:url|image)" content=")(\/[^"]*)/g, '$1'+origin+'$2')
    .replace(/(<meta name="twitter:image" content=")(\/[^"]*)/g, '$1'+origin+'$2')
    .replace(/"(url|image)":"(\/[^"]*)"/g, '"$1":"'+origin+'$2"')
  const html=split<0?head:head+source.slice(split)
  const response=new Response(html,result)
  response.headers.delete('Content-Length')
  response.headers.set('Content-Type','text/html; charset=utf-8')
  response.headers.set('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
  response.headers.set('X-Content-Type-Options','nosniff')
  response.headers.set('Vary','Accept')
  response.headers.set('Link',pageLinks)
  return response
}

/** The page an agent sees must hold the work itself, and a withdrawn work must not look like a live one. */
async function shellPage(req:Request,call:(req:Request)=>Promise<Response>):Promise<{status:number;page:ReturnType<typeof homePage>;markdown?:string}> {
  const {origin,pathname}=new URL(req.url), [,group,id='']=pathname.split('/')
  if(group==='room') return {status:200,page:draftPage(origin,id)}
  if(group==='new') return {status:200,page:editorPage}
  if(group!=='p') return {status:200,page:homePage(origin)}
  const result=await call(new Request(origin+'/api/p/'+id.replace(/\.md$/,'')))
  const project=result.ok?parseProject(await result.json().catch(()=>null)):null
  if(project) {
    try {
      const {markdown,...page}=readable(project)
      return {status:200,markdown,page:{...page,head:'<link rel="alternate" type="text/markdown" href="/p/'+id.replace(/\.md$/,'')+'.md">'}}
    } catch { /* The application can still open formats this version cannot describe. */ }
  }
  if(result.status===410) return {status:410,page:{title:'作品已删除 · inkFlow',description:'这件作品已被删除。',html:'<h1>这件作品已被删除</h1>'}}
  const status=project||result.ok?200:result.status===404||result.status===403?404:503
  return {status,page:status===200?{title:'inkFlow',description:'inkFlow 作品',html:'<p>请用浏览器打开这件作品。</p>'}
    :{title:'找不到作品 · inkFlow',description:'作品不存在或已撤下。',html:'<h1>找不到这件作品</h1><p>链接有误，或作者已经撤下。</p>'}}
}

async function serve(req:Request,services:Services,call:(req:Request)=>Promise<Response>) {
  const url=new URL(req.url)
  if(req.method!=='GET'&&req.method!=='HEAD') return missing()
  const found=discovery(url.origin,url.pathname)
  if(found) return found
  const doc=/^\/docs(?:\/([a-z]*(?:\.md)?))?$/.exec(url.pathname)
  if(doc) return docs(req,services,doc[1]??'')
  const mirror=/^\/p\/[\w-]+\.md$/.test(url.pathname)
  if(!mirror&&!shell.test(url.pathname)) {
    const file=await services.assets(req)
    // The mark stands on every page, also in place of itself while the page is still loading.
    if(url.pathname==='/inkflow.svg'&&file.ok) {
      const mark=new Response(file.body,file)
      mark.headers.set('Cache-Control','public, max-age=86400')
      return mark
    }
    // These addresses change with their content.
    if(file.status>=400||!url.pathname.startsWith('/assets/')&&!(url.pathname.startsWith('/home/')&&url.searchParams.has('v'))) return file
    const kept=new Response(file.body,file)
    kept.headers.set('Cache-Control','public, max-age=31536000, immutable')
    return kept
  }
  const {status,page,markdown}=await shellPage(req,call)
  if(mirror||markdown&&/\btext\/markdown\b/.test(req.headers.get('Accept')??'')) {
    return markdown?markdownPage(markdown,url.origin+url.pathname.replace(/\.md$/,''),false):missing()
  }
  const result=await services.assets(new Request(new URL('/index.html',url)))
  const response=new Response(fill(await result.text(),page),{status:result.ok?status:result.status,headers:result.headers})
  for(const name of ['ETag','Content-Length','Last-Modified']) response.headers.delete(name)
  response.headers.set('Content-Type','text/html; charset=utf-8')
  response.headers.set('Content-Security-Policy',contentSecurity)
  response.headers.set('Referrer-Policy','no-referrer')
  response.headers.set('Vary','Accept')
  response.headers.set('Link',pageLinks)
  if(url.pathname!=='/') response.headers.set('X-Robots-Tag','noindex, nofollow')
  response.headers.set('X-Content-Type-Options','nosniff')
  // no-transform keeps the text of a published work as it is, but also stops compression. The other pages hold no user text.
  response.headers.set('Cache-Control',url.pathname.startsWith('/p/')?'no-cache, no-transform':'no-cache')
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

/** A renewed or replaced session cookie travels with whatever the request answered, unless that answer sets its own. */
function carry(response:Response,cookies:string[]) {
  const name=(cookie:string)=>cookie.slice(0,cookie.indexOf('='))
  const own=new Set(response.headers.getSetCookie().map(name))
  const added=cookies.filter(cookie=>!own.has(name(cookie)))
  return added.length&&response.status!==101?withCookies(response,added):response
}

async function handle(input:Request,services:Services):Promise<Response> {
  const url=new URL(input.url), path=url.pathname
  if(path.startsWith('/.well-known/oauth-')) return services.db&&services.mcp&&input.method==='GET'&&oauthMetadata(url.origin,path)||missing()
  // Another authorization server fetches this to learn who this site is, before anyone there signs in.
  const client=/^\/oauth\/clients\/(x[a-f0-9]{32})\.json$/.exec(path)?.[1]
  if(client) {
    const known=services.db&&input.method==='GET'&&await services.db.one("SELECT 1 AS found FROM oauth_clients WHERE key=? AND origin=? AND kind='document'",client,url.origin)
    return known?json(clientDocument(url.origin,client),200,{'Cache-Control':'public, max-age=3600'}):missing()
  }
  // A client opens the consent address from another site. Its other two calls come from outside a browser page.
  const consent=path==='/oauth/authorize'
  // An approval page of the connector gateway comes back here from the other service's site.
  if(path==='/oauth/callback'&&services.gateway) {
    const {user,cookies}=await identify(services,input)
    return carry(await services.gateway.returned(input,user),cookies)
  }
  if(!path.startsWith('/api/')&&path!=='/mcp'&&!/^\/oauth\/(?:authorize|token|register)$/.test(path)) return serve(input,services,r=>handle(r,services))
  const origin=input.headers.get('Origin')
  if(origin&&origin!==url.origin) return forbidden()
  // Both arrive from another site's page, and each checks a one-time state of its own.
  const google=input.method==='GET'&&path==='/api/auth/callback/google'
  const callback=google||input.method==='GET'&&/^\/api\/connections\/oauth\/[a-z][a-z0-9-]{0,39}\/callback$/.test(path)
  if(input.headers.get('Sec-Fetch-Site')==='cross-site'&&!callback&&!consent) return forbidden()
  const isZip=path==='/api/bundles'||/^\/api\/rooms\/[\w-]+\/bundle$/.test(path)
  // Only an upload may be this large. Every other request keeps its own limit.
  const isFile=input.method==='POST'&&/^\/api\/rooms\/[\w-]+\/assets$/.test(path)
  const limit=isFile?assetLimits.bytes:isZip?4*1024*1024:1024*1024
  const oversized=()=>isFile?json({error:'limit_exceeded',message:'单个文件最大 25 MiB。'},413):tooLarge()
  if(Number(input.headers.get('Content-Length'))>limit) return oversized()
  const bytes=await readBytes(input.body,limit)
  // A change to a document or board carries no kind. Its address already says what it is.
  const isChange=/^\/api\/rooms\/[\w-]+\/composition$/.test(path)
  if(!bytes||(!isZip&&!isFile&&!isChange&&path!=='/mcp'&&bytes.length>128*1024&&!isNative(bytes))) return oversized()
  // A file is passed on as bytes. Wrapping it in a second request would hold it in memory twice.
  const req=input.body&&!isFile?new Request(input.url,{method:input.method,headers:input.headers,body:bytes}):input
  const method=req.method
  // An agent sign-in starts before anyone is known, and each one is stored.
  if(path==='/oauth/authorize'||path==='/api/agent-login'&&method==='POST') {
    const slow=await throttle(services,req,'agent-login',[['ip',30,600],['ip',200,86400]])
    if(slow) return slow
  }
  if(path.startsWith('/oauth/')) return services.db?oauthServer(req,services.db,path):missing()
  if(path==='/mcp'&&services.mcp) return services.mcp(req,r=>handle(r,services))
  if(path==='/api/sdk'&&method==='GET') {
    return json({version:1,cliVersion:cli.version,guide:'/llms.txt',module:'/sdk.js',cli:'/inkflow.mjs',skill:'/.well-known/agent-skills/index.json',openapi:'/openapi.json',docs:'/docs',declarations:'/inkflow.d.ts',schema:'/inkflow.schema.json',
      limits:{files:32,bytes:96*1024,nativeBytes:768*1024,...recordLimits},
      connections:services.registry.describe(),mcp:services.mcp?'/mcp':null,
      bundles:services.storage?packageLimits:null,server:!!services.runtime})
  }
  if(path==='/api/health'&&method==='GET') return json({ok:true,version:1})
  if(path==='/api/preview/invoke'&&method==='POST') {
    const {name,input}=await payload(req)
    return typeof name==='string'?services.registry.invoke(name,input):invalid()
  }
  const {user,cookies}=await identify(services,req)
  try {
    return carry(await route(req,services,user,bytes),cookies)
  } catch(error) {
    if(error instanceof Gone) return carry(gone(),cookies)
    throw error
  }
}

async function route(req:Request,services:Services,user:Identity|null,bytes:Uint8Array<ArrayBuffer>):Promise<Response> {
  const url=new URL(req.url), path=url.pathname, {method}=req
  if(/^\/api\/connections\/oauth(?:\/[a-z][a-z0-9-]{0,39}(?:\/callback)?)?$/.test(path)) return connectors(req,services,user)
  const agent=/^\/api\/agent-login(?:\/(token|approve|refuse))?$/.exec(path)
  if(agent) return services.db?agentLogin(req,services.db,user,agent[1]):missing()
  if(path==='/api/auth/callback/google') return method==='GET'&&services.db?googleCallback(req,services,user):missing()
  const own=/^\/api\/login(?:\/([a-z]+(?:\/[\w-]+)?))?$/.exec(path)
  if(own) return services.db?signIn(req,services,user,own[1]??''):missing()
  const invited=/^\/api\/invitations(?:\/([\w-]{36}))?$/.exec(path)
  if(invited) return services.db?invitations(req,services,user,invited[1]):missing()
  if(path==='/api/compose'&&method==='POST') return compose(req,services,user)
  if(/^\/api\/connections(?:\/[\w-]+(?:\/(?:activity|invoke))?)?$/.test(path)) return connectors(req,services,user)
  if(/^\/api\/services(?:\/(?:address|requests\/[\w-]{36}|[\w-]{36}(?:\/(?:signin|refresh|another))?))?$/.test(path)) return panel(req,services,user)
  if(path==='/api/bundles'&&method==='POST') return upload(req,services,user,bytes)
  if(path==='/api/rooms'&&method==='POST') {
    const permit=await creation(req,services,user)
    if(!permit) return forbidden()
    const data=await payload(req)
    if(data.kind==='bundle') return invalid('作品包请上传 ZIP，地址是 POST /api/bundles。')
    return makeRoom(req,services,permit,crypto.randomUUID(),data)
  }
  if(services.db&&(/^\/api\/(session|workspaces|projects|mentions|pins|trash)(?:\/|$)/.test(path)||path==='/api/rooms'&&method==='GET')) {
    return account(req,{services,user,disconnect:(space,person)=>disconnect(services,space,person)})
  }
  const match=/^\/api\/(rooms|p)\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})(?:\/([a-z]+)(?:\/([\w-]{1,96}))?)?$/.exec(path)
  if(!match) return missing()
  const [,group,id,route='',child]=match
  const reader=group==='p'
  if(!route&&method!=='GET'&&(reader||method!=='PUT'&&method!=='DELETE')) return missing()
  if(reader&&!['','data','changes','invoke','bundle','run','links','actor','assets'].includes(route)&&!(route==='live'&&child)) return missing()
  const scope=await scopeFor(req,services,user,id,reader)
  // Without a block id, live is the editor's notification socket.
  if(route==='live'&&child) return method==='POST'?liveBlock(scope,child):missing()
  if(route==='actor'&&!child&&method==='POST') return actorEndpoint(scope)
  if(route==='browser'&&!reader&&!child&&method==='POST'&&services.db) return preparePreview(services.db,user,req,id)
  if(route==='composition'&&!reader&&!child&&(method==='GET'||method==='PUT')) return composition(scope)
  if(route==='composition'&&!reader&&!child&&method==='PATCH') return forward(scope,'save',bytes)
  if(route==='clone'&&!child&&method==='POST') return clone(scope,copyBundle)
  if(route==='project'&&!reader&&!child&&method==='PUT') return move(scope)
  if(!route&&method==='DELETE') return remove(scope)
  if(route==='bundle'&&!child) {
    if(method==='GET') return download(scope)
    if(!reader&&method==='PUT') return upload(req,services,user,bytes,scope)
    return missing()
  }
  if(route==='assets') return assets(scope,child,bytes)
  if(route==='links') return links(scope,child)
  if(route==='people'&&!reader&&!child&&method==='GET') return people(scope)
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
