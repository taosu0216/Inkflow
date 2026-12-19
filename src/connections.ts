import { createRegistry, credentials, providerError, providerResult, validateAction, type Action } from './connectors'
import { conflict, forbidden, identifier, invalid, json, missing, object, payload, unavailable } from './http'
import { authorization, editable, type Identity } from './identity'
import { oauth, renew } from './oauth'
import type { Database, Metadata } from './platform'
import { remoteMcp, type Sender } from './remote'
import type { RequestScope, Services } from './services'
import { vault } from './vault'

type Connection={id:string; name:string; description:string; owner:string; workspace:string|null; config:string; contract:string;oauth:string|null}
type Linked=Connection & {audience:'personal'|'team'|'public'}
const descriptor=({name,method='GET',inputs,description,fields,tool}:Action)=>({name,method,inputs,description,fields,tool})
const summary=(definition:Connection,user:Identity)=>({
  ...JSON.parse(definition.contract),id:definition.id,name:definition.name,description:definition.description,
  workspace:definition.workspace,owned:definition.owner===user.id,
})

async function visible(db:Database,user:Identity,id:string) {
  const item=await db.one<Connection>('SELECT * FROM connections WHERE id=?',id)
  if(!item) return null
  if(item.workspace) return await authorization(db,user,'workspace',item.workspace)?item:null
  return !user.scope&&item.owner===user.id?item:null
}
async function execute(services:Services,entry:Connection,user:Identity|null,input:unknown,room:string,origin:string,send?:Sender) {
  const {db,cipher}=services
  if(!db||!cipher) return unavailable()
  const action=await (await vault(cipher)).open<Action>(entry.id,entry.config)
  const grant=entry.oauth?await oauth({db,cipher,config:services.oauth,origin,send}).access(entry.owner,entry.oauth,action.url,entry.workspace):null
  if(grant&&!(grant instanceof Response)) action.token=grant.token
  let response=grant instanceof Response?grant:await createRegistry([action],grant?.send??send).invoke(entry.name,input)
  if(grant&&!(grant instanceof Response)&&grant.rejected()) response=renew()
  // The audit trail deliberately excludes requests, upstream payloads, and all credentials.
  await db.run('INSERT INTO activity(id,connection,room,actor,action,status) VALUES(?,?,?,?,?,?)',
    crypto.randomUUID(),entry.id,room,user?.id??null,action.method||'GET',response.status)
  return response
}

export async function connectors(req:Request,services:Services,user:Identity|null,send?:Sender) {
  const {db,cipher}=services
  if(!db||!cipher) return unavailable()
  if(!user) return forbidden()
  const {method}=req,url=new URL(req.url)
  const [, , ,id,op]=url.pathname.split('/')
  const authorizations=()=>oauth({db,cipher,config:services.oauth,origin:url.origin,send})
  if(id==='oauth') return authorizations().route(req,user)
  const body=await payload(req)
  if(id==='discover'&&method==='POST') {
    const probe={name:'probe',url:body.url,description:'',fields:[],inputs:{},token:body.token,header:body.header}
    if(!validateAction(probe,url.origin)) return invalid()
    if(body.oauth!==undefined) {
      if(probe.token||probe.header==='X-API-Key') return invalid()
      const auth=authorizations(),key=await auth.select(user,body.oauth,probe.url)
      if(!key) return forbidden()
      const grant=await auth.access(user.id,key,probe.url)
      if(grant instanceof Response) return grant
      probe.token=grant.token
      send=grant.send
    }
    try {
      const result=await remoteMcp(probe.url,credentials(probe),undefined,{},send)
      if(!Array.isArray(result?.tools)) return providerError()
      return providerResult({tools:result.tools.filter(object).slice(0,100).map(({name,description,inputSchema})=>({name,description,inputSchema}))},probe.token)
    } catch {return providerError()}
  }
  if(!id&&method==='GET') {
    const workspace=url.searchParams.get('workspace')||user.scope
    if(workspace&&!await authorization(db,user,'workspace',workspace)) return forbidden()
    const items=await db.all<Connection>('SELECT id,name,description,owner,workspace,contract FROM connections WHERE workspace=? OR (workspace IS NULL AND owner=? AND ? IS NULL) ORDER BY rowid DESC',
      workspace,user.id,user.scope)
    const connections=items.map(item=>summary(item,user))
    const providers=!user.scope&&(services.oauth||connections.some(item=>item.oauth))?await authorizations().list(user.id):undefined
    return json({connections,providers})
  }
  if(!id&&method==='POST') {
    const workspace=typeof body.workspace==='string'?body.workspace:null
    if(workspace) {
      const access=await authorization(db,user,'workspace',workspace)
      if(!editable(access?.role)) return forbidden()
    } else if(user.scope||body.workspace!=null) return forbidden()
    const action=body.action
    if(!validateAction(action,url.origin)) return invalid()
    if(services.registry.describe().some(item=>item.name===action.name)) return conflict()
    let grant:string|null=null
    if(body.oauth!==undefined) {
      if(action.token||action.header==='X-API-Key') return invalid()
      grant=await authorizations().select(user,body.oauth,action.url)
      if(!grant) return forbidden()
    }
    const contract={...descriptor(action),oauth:body.oauth}
    const key=crypto.randomUUID()
    const encrypted=await (await vault(cipher)).lock(key,action)
    const inserted=await db.run('INSERT OR IGNORE INTO connections(id,owner,workspace,name,description,config,contract,oauth) VALUES(?,?,?,?,?,?,?,?)',
      key,user.id,workspace,action.name,action.description,encrypted,JSON.stringify(contract),grant)
    return inserted?json({id:key,workspace,...contract},201):conflict()
  }
  if(!id) return missing()
  const item=await visible(db,user,id)
  if(!item) return missing()
  if(op==='invoke'&&method==='POST') return execute(services,item,user,body.input,'',url.origin,send)
  const access=item.workspace?await authorization(db,user,'workspace',item.workspace):null
  if(item.owner!==user.id&&access?.role!=='owner') return forbidden()
  if(op==='activity'&&method==='GET') {
    const events=await db.all('SELECT room,action,status,created FROM activity WHERE connection=? ORDER BY rowid DESC LIMIT 40',id)
    return json({events})
  }
  if(!op&&method==='DELETE') {
    await db.run('DELETE FROM connections WHERE id=?',id)
    return json({revoked:true})
  }
  if(!op&&method==='PATCH'&&item.owner===user.id) {
    if(item.oauth) return forbidden()
    if(typeof body.token!=='string') return invalid()
    const box=await vault(cipher)
    const action=await box.open<Action>(id,item.config)
    action.token=body.token
    if(!validateAction(action,url.origin)) return invalid()
    await db.run('UPDATE connections SET config=? WHERE id=?',await box.lock(id,action),id)
    return json({updated:true})
  }
  return missing()
}

export async function links(scope:RequestScope,child?:string) {
  const {user,req,services:{db},id,reader}=scope
  if(!user||!db) return forbidden()
  const meta=await scope.meta()
  if(!meta||reader&&!meta.manifest) return missing()
  if(!reader&&!meta.canEdit) return forbidden()
  const member=await authorization(db,user,'room',id)
  const {method}=req
  if(method==='GET'&&!child) {
    const list=await db.all<{name:string;connection:string;audience:string}>(
      "SELECT name,connection,'personal' AS audience FROM personal_links WHERE room=? AND person=? AND ? IS NULL",id,user.id,user.scope)
    if(member) list.push(...await db.all<typeof list[number]>('SELECT name,connection,audience FROM links WHERE room=?',id))
    return json({links:list})
  }
  const data=await payload(req)
  if(method==='DELETE'&&child) {
    const found=await visible(db,user,child)
    if(!found) return missing()
    if(found.workspace) {
      if(reader||member?.workspace!==found.workspace||!editable(member.role)) return forbidden()
      await db.run('DELETE FROM links WHERE room=? AND connection=?',id,child)
    } else await db.run('DELETE FROM personal_links WHERE room=? AND connection=? AND person=?',id,child,user.id)
    return json({revoked:true})
  }
  if(method!=='POST'||child||typeof data.connection!=='string') return invalid()
  const item=await visible(db,user,data.connection)
  if(!item) return forbidden()
  const {audience}=data
  if(!item.workspace) {
    if(audience!=='personal') return forbidden()
    if(reader&&!meta.manifest?.connections.includes(item.name)&&!meta.manifest?.serverConnections?.includes(item.name)) return forbidden()
    await db.run('INSERT OR REPLACE INTO personal_links(room,person,name,connection) VALUES(?,?,?,?)',id,user.id,item.name,item.id)
  } else {
    if(reader||!editable(member?.role)||member?.workspace!==item.workspace) return forbidden()
    if(audience!=='team'&&audience!=='public') return invalid()
    if(audience==='public'&&(user.scope||user.id!==item.owner&&member.role!=='owner')) return forbidden()
    await db.run('INSERT OR REPLACE INTO links(room,name,connection,audience) VALUES(?,?,?,?)',id,item.name,item.id,audience)
  }
  return json({name:item.name,audience},201)
}

export async function invoke(scope:RequestScope,meta:Metadata,name:string,input:unknown,send?:Sender,server=false) {
  const {user,id,reader,services}=scope
  const grants=reader?meta.manifest:meta.draftManifest
  if(!identifier(name)||!(grants?.connections.includes(name)||(server&&grants?.serverConnections?.includes(name)))) return forbidden()
  if(services.registry.describe().some(action=>action.name===name)) return services.registry.invoke(name,input)
  const db=services.db
  if(!db||!services.cipher) return forbidden()
  const personal=user&&!user.scope?await db.one<Linked>(
    "SELECT c.*,'personal' AS audience FROM personal_links l JOIN connections c ON c.id=l.connection WHERE l.room=? AND l.person=? AND l.name=?",
    id,user.id,name):null
  const chosen=personal??await db.one<Linked>('SELECT c.*,l.audience FROM links l JOIN connections c ON c.id=l.connection WHERE l.room=? AND l.name=?',id,name)
  if(!chosen) return forbidden()
  if(chosen.audience==='team'||chosen.audience==='public'&&!reader) {
    const member=await authorization(db,user,'room',id)
    if(!member||member.workspace!==chosen.workspace) return forbidden()
  }
  return execute(services,chosen,user,input,id,new URL(scope.req.url).origin,send)
}
