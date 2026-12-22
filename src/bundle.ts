import { zipSync } from 'fflate'
import { actor } from './actor'
import { packageLimits, readArchive } from './archive'
import { RequestError } from './errors'
import type { Project } from './domain'
import { conflict, forbidden, invalid, json, label, missing, payload, tooLarge, unavailable } from './http'
import { creation, forward, makeRoom } from './meta'
import type { Identity } from './identity'
import type { Metadata } from './platform'
import type { RequestScope, Services } from './services'

const prefix=(room:string,version:string)=>'artifacts/'+room+'/'+version+'/'
const decoder=new TextDecoder('utf-8',{fatal:true})

export async function upload(req:Request,services:Services,user:Identity|null,archive:Uint8Array,
  update?:RequestScope,copyTitle?:string) {
  const {storage}=services
  if(!storage) return unavailable()
  const params=new URL(req.url).searchParams
  const permit=update?null:await creation(req,services,user)
  const revision=Number(params.get('revision'))
  if(update) {
    const state=await update.meta()
    if(!state?.canEdit) return forbidden()
    if(!Number.isSafeInteger(revision)||revision<=0) return invalid('更新作品包请在网址里填写 revision，用上次的版本号。')
    if(state.revision!==revision) return conflict(state.revision)
  } else if(!permit) return forbidden()
  const title=label(copyTitle??params.get('title'),120)
  if(!title||!archive.byteLength) return invalid('请在网址里填写 title（1 至 120 个字），并把 ZIP 放在请求内容里。')
  const id=update?.id||crypto.randomUUID(), version=crypto.randomUUID(), path=prefix(id,version)
  let files
  try {files=readArchive(archive)}
  catch(error){return error instanceof RequestError&&error.status===413?json({error:'limit_exceeded',message:error.message},413)
    :invalid(error instanceof RequestError?error.message:undefined)}
  const server=files['server.js']
  const metadata={id:version,files:Object.keys(files).length,bytes:archive.byteLength,server:!!server}
  const project:Project={title,kind:'bundle',files:{'inkflow.bundle.json':JSON.stringify(metadata)}}
  try {
    if(files['inkflow.json']) project.files['inkflow.json']=decoder.decode(files['inkflow.json'])
  } catch {return invalid()}
  // A separate browser object prevents the source archive and server entry from ever crossing the reader boundary.
  const frontend=zipSync(Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('dist/'))),{level:0})
  if(frontend.byteLength>packageLimits.bytes+256*1024) return tooLarge()
  const objects=Object.entries({archive,frontend,...(server?{server}:{})})
  const cleanup=()=>Promise.allSettled(objects.map(([name])=>storage.delete(path+name)))
  const stored=await Promise.allSettled(objects.map(([name,value])=>storage.put(path+name,value)))
  if(stored.some(r=>r.status==='rejected')) {await cleanup(); return unavailable()}
  let response:Response
  if(!update) response=await makeRoom(req,services,permit!,id,project)
  else {
    const headers=new Headers(update.headers)
    headers.set('Content-Type','application/json')
    response=await forward({...update,headers,req:new Request(new URL('/api/rooms/'+id,req.url),{method:'PUT'})},
      'save',new TextEncoder().encode(JSON.stringify({revision,draft:project})))
    if(response.ok) return json({id,revision:revision+1})
  }
  if(!response.ok&&response.status<500) await cleanup()
  return response
}

export async function download(scope:RequestScope) {
  const {id,reader,services,req}=scope
  if(!services.storage) return unavailable()
  const state=await scope.meta()
  if(!state||reader&&!state.publishedRevision) return missing()
  const params=new URL(req.url).searchParams
  const source=params.get('source')==='1'
  if(source?(reader||!state.canEdit):(!reader&&!state.canRead)) return forbidden()
  const head=reader?state.bundle:state.draftBundle
  const version=params.get('version')??head?.id
  if(!version||!/^[a-f0-9-]{36}$/.test(version)||(reader&&head?.id!==version)) return missing()
  const file=await services.storage.get(prefix(id,version)+(source?'archive':'frontend'))
  if(!file) return missing()
  return new Response(file,{headers:{'Content-Type':'application/zip','Cache-Control':'private, no-store',
    'Content-Disposition':'attachment; filename="inkflow.zip"','X-Content-Type-Options':'nosniff'}})
}

export async function copyBundle(scope:RequestScope,draft:Project) {
  const {req,id,services,user}=scope
  const version=JSON.parse(draft.files['inkflow.bundle.json']).id
  const archive=await services.storage?.get(prefix(id,version)+'archive')
  if(!archive) return missing()
  return upload(req,services,user,archive,undefined,draft.title.slice(0,114)+' · 副本')
}

export async function runBundle(scope:RequestScope,invoke:(state:Metadata,name:string,input:unknown)=>Promise<Response>) {
  const {req,services,reader,headers,id}=scope
  if(!services.runtime) return json({error:'runtime_unavailable'},503)
  const state=await scope.meta()
  if(!state||reader&&!state.publishedRevision) return missing()
  if(!reader&&!state.canEdit) return forbidden()
  const bundle=reader?state.bundle:state.draftBundle
  if(!bundle?.server) return missing()
  const {viewer,path,input}=await payload(req)
  if(typeof viewer!=='string'||!/^[-\w]{16,128}$/.test(viewer)||typeof path!=='string'||
    !/^\/(?!\/)/.test(path)||path.length>1024||/[\\#\s]/.test(path)) return invalid()
  const code=await services.storage?.get(prefix(id,bundle.id)+'server')
  if(!code) return missing()
  const trusted=new Headers(headers)
  trusted.set('x-inkflow-server',String(reader?state.publishedRevision:state.revision))
  const data=(command:unknown)=>services.rooms.dispatch(id,'data',new Request(
    new URL('/api/'+(reader?'p':'rooms')+'/'+id+'/data',req.url),
    {method:'POST',headers:trusted,body:JSON.stringify({viewer,command})}))
  return services.runtime({
    version:bundle.id,code:decoder.decode(code),path,input,data,actor:()=>actor(scope,state,viewer),
    call:(name,args)=>invoke(state,name,args),
  })
}
