import { indexRoom } from './account'
import { adoptOwn, filesOf } from './assets'
import { Gone } from './errors'
import { forbidden, invalid, json, label, missing, payload } from './http'
import { accessFor, authorization, bearer, currentProject, editable, type Identity } from './identity'
import { place, workKey, workOrder, type Placed } from './order'
import type { Metadata } from './platform'
import type { Services, RequestScope } from './services'
import type { Project } from './domain'

function roomHeaders(req:Request) {
  const headers=new Headers()
  for(const name of ['Authorization','Upgrade','Sec-WebSocket-Protocol','Mcp-Session-Id','MCP-Protocol-Version',
    'Last-Event-ID','Accept','Content-Type']) {
    const value=req.headers.get(name)
    if(value) headers.set(name,value)
  }
  // Tells one browser from another when they share a link. The room sets it, and no other cookie is passed on.
  const device=/(?:^|;\s*)ink_device=([\w-]{43})(?:;|$)/.exec(req.headers.get('Cookie')??'')?.[1]
  if(device) headers.set('x-inkflow-device',device)
  return headers
}

/** The program at work, shown beside its owner. A name grants nothing, so an agent may state its own. */
function agentName(req:Request,user:Identity) {
  if(!user.scope||!user.agent) return
  try {
    const stated=label(decodeURIComponent(req.headers.get('X-Inkflow-Agent')??''),32)
    if(stated) return stated
  } catch {/* Not a valid header. The sign-in label remains. */}
  return Array.from(user.agent.split(' · ')[0]).slice(0,32).join('')
}

export async function scopeFor(req:Request,services:Services,user:Identity|null,id:string,reader:boolean):Promise<RequestScope> {
  const headers=roomHeaders(req)
  const key=bearer(req)
  const invite=key&&!key.startsWith('ink_')||headers.get('Sec-WebSocket-Protocol')?.includes('edit.')
  if(reader||!invite) headers.delete('Authorization')
  if(!reader&&user&&services.db) {
    const member=invite?null:await authorization(services.db,user,'room',id)
    if(member) headers.set('x-inkflow-access',accessFor(member.role))
    if(member?.role==='owner'&&!user.scope) headers.set('x-inkflow-invite','1')
    headers.set('x-inkflow-user',user.id+':'+user.pass)
    if(member&&user.expires) headers.set('x-inkflow-expires',String(user.expires))
    const agent=agentName(req,user)
    if(agent) headers.set('x-inkflow-agent',encodeURIComponent(agent))
    headers.set('x-inkflow-actor',encodeURIComponent(agent?agent+'（'+Array.from(user.name).slice(0,24).join('')+'）':user.name))
  }
  const meta=async()=>{
    const trusted=new Headers(headers)
    trusted.set('x-inkflow-internal','1')
    trusted.delete('Upgrade')
    const response=await services.rooms.dispatch(id,'meta',new Request(new URL('/api/rooms/'+id+'/meta',req.url),{headers:trusted}))
    if(response.status===410) throw new Gone()
    return response.ok?response.json() as Promise<Metadata>:null
  }
  return {req,services,user,id,reader,headers,meta}
}

export async function disconnect(services:Services,workspace:string,userId:string,except?:string) {
  if(!services.db) return
  const ids=await services.db.all<{id:string}>('SELECT a.id FROM artifacts a JOIN projects p ON a.project=p.id WHERE p.workspace=?',workspace)
  // Keep the number of simultaneous Durable Object requests bounded.
  for(let start=0;start<ids.length;start+=5) {
    await Promise.all(ids.slice(start,start+5).map(({id})=>services.rooms.dispatch(id,'disconnect',
      new Request('https://rooms.invalid/api/rooms/'+id+'/disconnect',{
        headers:{'x-inkflow-internal':'1'},method:'POST',body:JSON.stringify({userId,except}),
      }))))
  }
}

export async function creation(req:Request,services:Services,user:Identity|null) {
  const key=bearer(req)
  if(services.creationKey&&key===services.creationKey) return {projectId:null,user:null}
  if(!services.db||!user||key&&!key.startsWith('ink_')) return null
  const target=await currentProject(services.db,user,new URL(req.url).searchParams.get('project'))
  return target&&editable(target.role)?{projectId:target.projectId,user}:null
}

export async function makeRoom(req:Request,services:Services,permit:NonNullable<Awaited<ReturnType<typeof creation>>>,
  id:string,project:unknown) {
  const headers=new Headers({'Content-Type':'application/json','x-inkflow-room':id})
  if(permit.projectId) headers.set('x-inkflow-project',permit.projectId)
  if(permit.user) {
    const agent=agentName(req,permit.user)
    headers.set('x-inkflow-actor',encodeURIComponent(agent?agent+'（'+Array.from(permit.user.name).slice(0,24).join('')+'）':permit.user.name))
  }
  const create=new Request(new URL('/api/rooms',req.url),{method:'POST',body:JSON.stringify(project),headers})
  const response=await services.rooms.dispatch(id,'create',create)
  if(!response.ok||!permit.projectId||!services.db) return response
  const {title,kind}=project as Project
  await indexRoom(services.db,{id,title,kind,projectId:permit.projectId,updatedAt:new Date().toISOString(),revision:1,publishedRevision:null})
  // An imported draft names files by address. The ones its creator can already read come with it.
  if(permit.user) await adoptOwn(services,req,permit.user,id,filesOf(project as Project))
  // Members authenticate with their own session. An editor cannot keep a permanent room key after removal.
  return json({id,key:'',revision:1},201)
}

export async function forward(scope:RequestScope,op:string,body?:Uint8Array|null) {
  const {req,services,id}=scope, headers=new Headers(scope.headers)
  // A request a page sent straight here. The room holds back content that an outdated page would damage.
  if(req.headers.get('Sec-Fetch-Site')==='same-origin') headers.set('x-inkflow-browser','1')
  const init:RequestInit={method:req.method,headers}
  if(body?.length) init.body=body as Uint8Array<ArrayBuffer>
  const response=await services.rooms.dispatch(id,op,new Request(req.url,init))
  if(response.ok&&services.db&&!scope.reader&&
    (op==='save'||op==='publish'||op==='restore'||op==='unpublish')) {
    const state=await scope.meta()
    if(state&&state.projectId!==id) await indexRoom(services.db,state)
  }
  return response
}

/** A change the gateway has already decided on, passed to the room. */
export const tell=(services:Services,req:Request,id:string,op:string,body?:unknown)=>services.rooms.dispatch(id,op,
  new Request(new URL('/api/rooms/'+id+'/'+op,req.url),{method:'POST',headers:{'x-inkflow-internal':'1'},body:body?JSON.stringify(body):undefined}))

/**
 * A work moves to a place in a project of the same space, its own included. Access follows the space, so nobody gains or loses it.
 * The catalog decides what everyone reads. The room keeps its own copy, written first so that a failure changes nothing seen.
 */
export async function move(scope:RequestScope) {
  const {req,services,user,id}=scope, {project,before}=await payload(req)
  if(!services.db||typeof project!=='string') return invalid()
  const [from,to]=await Promise.all([authorization(services.db,user,'room',id),authorization(services.db,user,'project',project)])
  if(!editable(from?.role)||!to) return forbidden()
  if(from!.workspace!==to.workspace) return invalid('作品只能移到同一个空间里的项目。')
  const kept=await tell(services,req,id,'move',{project:to.projectId})
  if(!kept.ok) return kept
  await services.db.run('UPDATE artifacts SET project=? WHERE id=?',to.projectId,id)
  const others=await services.db.all<Placed>('SELECT a.id,a.position FROM artifacts a WHERE a.project=? AND a.deleted IS NULL AND a.id<>? ORDER BY '+workOrder,to.projectId,id)
  await place(services.db,workKey,others,id,before)
  return json({id,projectId:to.projectId})
}

export async function clone(scope:RequestScope,copyBundle:(scope:RequestScope,draft:Project)=>Promise<Response>) {
  const {req,services,user,id,headers}=scope
  const destination=await creation(req,services,user)
  if(!destination) return forbidden()
  const data=await services.rooms.dispatch(id,'read',new Request(new URL('/api/rooms/'+id,req.url),{headers}))
  if(!data.ok) return data.status===410?data:missing()
  const {draft}=await data.json() as {draft:Project}
  if(draft.kind==='bundle') return copyBundle(scope,draft)
  // Creating the copy lists its files too: whoever may clone is a member of the source's space.
  return makeRoom(req,services,destination,crypto.randomUUID(),{...draft,title:draft.title.slice(0,114)+' · 副本'})
}
