import { createRegistry, credentials, providerError, providerResult, validateAction, type Action } from './connectors'
import { parseProject, type Project } from './domain'
import { conflict, digest, forbidden, gone, identifier, invalid, json, missing, object, payload, unavailable } from './http'
import { authorization, editable, type Identity } from './identity'
import { agenda, resolvePeriod } from './connect/agenda'
import { apps } from './connect/catalog'
import { direct } from './connect/direct'
import { lent, placed, reachedThrough, sharedWith, spaceOfWork, use, type Contract } from './connect/panel'
import { readiness, shape, signature, unwrap } from './live'
import { describeNative } from './native'
import { oauth, renew } from './oauth'
import { providers } from './oauth-provider'
import type { Database, Metadata } from './platform'
import { remoteMcp, sendRequest, type Sender } from './remote'
import { reviewBlocks, type Live } from './review'
import type { RequestScope, Services } from './services'
import { vault } from './vault'

/** `service` marks an operation of a connected account. `from` is that account's service, for grouping. */
type Connection={id:string; name:string; description:string; owner:string; workspace:string|null; config:string; contract:string;oauth:string|null
  service:string|null; from?:string|null; brand?:string|null}
type Linked=Connection & {audience:'personal'|'team'|'public'}
/** `reads` is a person's word that a POST or a remote tool only queries, so it may run by itself. */
type Declared=Action & {reads?:boolean}
const descriptor=({name,method='GET',inputs,description,fields,tool,reads}:Declared)=>({name,method,inputs,description,fields,tool,
  ...(reads&&(method==='POST'||method==='MCP'))&&{reads}})
const summary=(definition:Connection,user:Identity)=>({
  ...JSON.parse(definition.contract),id:definition.id,name:definition.name,description:definition.description,
  workspace:definition.workspace,owned:definition.owner===user.id,
  ...definition.service&&{account:definition.service,from:definition.from,brand:definition.brand},
})

async function visible(db:Database,user:Identity,id:string) {
  const item=await db.one<Connection>('SELECT * FROM connections WHERE id=?',id)
  if(!item) return null
  if(item.service) {
    // A program reaches only what its issuer lent it, of that person's own accounts.
    if(user.scope) return lent(item.owner,JSON.parse(item.contract) as Contract,user)?item:null
    // Its owner always has it. Others have it through a space it is shared with.
    if(item.owner===user.id) return item
    const workspace=await reachedThrough(db,user,item.service)
    return workspace?{...item,workspace}:null
  }
  if(item.workspace) return await authorization(db,user,'workspace',item.workspace)?item:null
  return !user.scope&&item.owner===user.id?item:null
}
async function execute(services:Services,entry:Connection,user:Identity|null,input:unknown,room:string,origin:string,send?:Sender) {
  const {db,cipher}=services
  if(!db||!cipher) return unavailable()
  // The audit trail deliberately excludes requests, upstream payloads, and all credentials.
  const record=(method:string,status:number)=>db.run('INSERT INTO activity(id,connection,room,actor,action,status) VALUES(?,?,?,?,?,?)',
    crypto.randomUUID(),entry.id,room,user?.id??null,method,status)
  if(entry.service) {
    const response=await use(services,entry,user,input,origin,send)
    await record('MCP',response.status)
    return response
  }
  const action=await (await vault(cipher)).open<Action>(entry.id,entry.config)
  const grant=entry.oauth?await oauth({db,cipher,config:services.oauth,origin,send}).access(entry.owner,entry.oauth,action.url,entry.workspace):null
  if(grant&&!(grant instanceof Response)) action.token=grant.token
  let response=grant instanceof Response?grant:await createRegistry([action],grant?.send??send).invoke(entry.name,input)
  if(grant&&!(grant instanceof Response)&&grant.rejected()) response=renew()
  await record(action.method||'GET',response.status)
  return response
}

export async function connectors(req:Request,services:Services,user:Identity|null,send?:Sender) {
  const {db,cipher}=services
  if(!db||!cipher) return unavailable()
  if(!user) return forbidden()
  const {method}=req,url=new URL(req.url)
  const [, , ,id,op]=url.pathname.split('/')
  const authorizations=()=>oauth({db,cipher,config:services.oauth,origin:url.origin,send})
  // A callback of a discovered service carries its authorization server's key in place of a provider id.
  const [,,,,provider,end]=url.pathname.split('/')
  // An application's callback has the plain name of the application. A provider which the deployment
  // registered under that name keeps working, since the state says which of the two asked.
  const app=id==='oauth'&&end==='callback'&&Object.hasOwn(apps,provider)&&(!providers(services.oauth,url.origin).some(item=>item.id===provider)||
    !!await db.one('SELECT 1 AS found FROM oauth_pending WHERE digest=? AND provider=?',await digest(url.searchParams.get('state')??''),'app:'+provider))
  if(app||id==='oauth'&&end==='callback'&&/^x[a-f0-9]{32}$/.test(provider)) {
    return method==='GET'&&!user.scope&&!user.preview?direct(services,url.origin,send).callback(req,user,app?'app:'+provider:provider):forbidden()
  }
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
      return providerResult({tools:result.tools!.filter(object).slice(0,100).map(({name,description,inputSchema,annotations})=>({
        name,description,inputSchema,
        // The service's own word. It only pre-fills the question a person answers.
        ...object(annotations)&&annotations.readOnlyHint===true&&{readOnly:true},
      }))},probe.token)
    } catch {return providerError()}
  }
  if(!id&&method==='GET') {
    const workspace=url.searchParams.get('workspace')||user.scope
    if(workspace&&!await authorization(db,user,'workspace',workspace)) return forbidden()
    const rows=await db.all<Connection>('SELECT c.id,c.name,c.description,c.owner,c.workspace,c.contract,c.service,s.name AS "from",s.service AS brand FROM connections c '+
      'LEFT JOIN services s ON s.id=c.service WHERE c.workspace=?1 OR (c.workspace IS NULL AND c.owner=?2 AND (?3 IS NULL OR c.service IS NOT NULL)) OR '+
      'c.service IN (SELECT service FROM service_spaces WHERE workspace=?1) ORDER BY c.rowid DESC',
      workspace,user.id,user.scope)
    const shared=await sharedWith(db,workspace)
    const items=rows.filter(item=>!(JSON.parse(item.contract) as Partial<Contract>).gone)
      .map(item=>item.service?{...item,workspace:shared.has(item.service)?workspace:null}:item)
    // Another person's account which its owner can no longer offer here is not listed. A program lists only what it was lent.
    const usable=items.filter(item=>!item.service||(user.scope?lent(item.owner,JSON.parse(item.contract) as Contract,user):item.workspace||item.owner===user.id))
    // A service's tools read in the order it gave them: the most used first, then the ones which only look.
    const rank=(item:Connection)=>{
      if(!item.service) return 0
      const {featured,reads}=JSON.parse(item.contract) as Contract
      return (featured?0:2)+(reads?1:2)
    }
    const connections=[...usable.filter(item=>!item.service),...usable.filter(item=>item.service).reverse().sort((a,b)=>rank(a)-rank(b))].map(item=>summary(item,user))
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
    if((action as Declared).reads!==undefined&&typeof (action as Declared).reads!=='boolean') return invalid()
    if(services.registry.describe().some(item=>item.name===action.name)) return conflict()
    let grant:string|null=null
    if(body.oauth!==undefined) {
      if(action.token||action.header==='X-API-Key') return invalid()
      grant=await authorizations().select(user,body.oauth,action.url)
      if(!grant) return forbidden()
    }
    // Members see which service an operation reaches, never its path or query.
    const contract={...descriptor(action),oauth:body.oauth,host:new URL(action.url).hostname}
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
  // Operations of a connected account go with it.
  if(item.service&&!op&&method==='DELETE') return invalid('请在「连接器」里断开这个服务。')
  if(op==='activity'&&method==='GET') {
    const events=await db.all('SELECT room,action,status,created FROM activity WHERE connection=? ORDER BY rowid DESC LIMIT 40',id)
    return json({events})
  }
  if(!op&&method==='DELETE') {
    await db.run('DELETE FROM connections WHERE id=?',id)
    return json({revoked:true})
  }
  if(!op&&method==='PATCH'&&typeof body.reads==='boolean') {
    const contract=JSON.parse(item.contract)
    // Confirming is for a signed-in person, and only a POST or a remote tool is in doubt.
    if(user.scope||user.preview) return forbidden()
    if(contract.method!=='POST'&&contract.method!=='MCP') return invalid('只有 POST 和 MCP 工具需要确认是否只查询。')
    if(contract.writes&&body.reads) return invalid('这个服务说明它会改数据。')
    await db.run('UPDATE connections SET contract=? WHERE id=?',JSON.stringify({...contract,reads:body.reads||undefined,
      ...item.service&&{confirmed:body.reads||undefined}}),id)
    return json({updated:true})
  }
  if(!op&&method==='PATCH'&&item.owner===user.id) {
    if(item.oauth||item.service) return forbidden()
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
    // The editor lists the operations of the space this work belongs to.
    return json({links:list,...member&&{workspace:member.workspace,role:member.role}})
  }
  const data=await payload(req)
  if(method==='DELETE'&&child) {
    const seen=await visible(db,user,child)
    if(!seen) return missing()
    const found=await placed(db,seen,member?.workspace)
    if(found.workspace) {
      if(reader||member?.workspace!==found.workspace||!editable(member.role)) return forbidden()
      await db.run('DELETE FROM links WHERE room=? AND connection=?',id,child)
    } else await db.run('DELETE FROM personal_links WHERE room=? AND connection=? AND person=?',id,child,user.id)
    return json({revoked:true})
  }
  if(method!=='POST'||child||typeof data.connection!=='string') return invalid()
  const chosen=await visible(db,user,data.connection)
  if(!chosen) return forbidden()
  const {audience}=data
  // The owner of an account may always use it for themselves, shared or not.
  const item=chosen.service&&audience==='personal'&&chosen.owner===user.id?{...chosen,workspace:null}:await placed(db,chosen,member?.workspace)
  if(!item.workspace) {
    // A shared account is visible to members, yet a personal link would use it for this work alone: owner only.
    if(audience!=='personal'||item.owner!==user.id||user.scope) return forbidden()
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
    "SELECT c.*,'personal' AS audience FROM personal_links l JOIN connections c ON c.id=l.connection AND c.owner=l.person WHERE l.room=? AND l.person=? AND l.name=?",
    id,user.id,name):null
  let chosen=personal??await db.one<Linked>('SELECT c.*,l.audience FROM links l JOIN connections c ON c.id=l.connection WHERE l.room=? AND l.name=?',id,name)
  if(!chosen) return forbidden()
  if(chosen.service&&!personal) {
    // The link counts only while the account is still shared with this work's space.
    chosen=await placed(db,chosen,await spaceOfWork(db,id))
    if(!chosen.workspace) return forbidden()
  }
  if(chosen.audience==='team'||chosen.audience==='public'&&!reader) {
    const member=await authorization(db,user,'room',id)
    if(!member||member.workspace!==chosen.workspace) return forbidden()
  }
  return execute(services,chosen,user,input,id,new URL(scope.req.url).origin,send)
}

type Problem='timeout'|'provider_error'|'oauth_required'|'input_mismatch'|'provider_account'|'unavailable'
type Outcome={data:unknown;at:number;size:number}|{problem:Problem;status?:number;at:number;size:number}

// One answer serves everyone who may ask the same question with the same credential. Callers check
// permission before they get here, so revoking access works at once.
const answers=new Map<string,{started:number;result:Promise<Outcome>;done?:Outcome}>()
const cached={entries:200,bytes:8*1024*1024,fresh:5000,answer:25_000,failure:5000,wait:12_000}

async function ask(services:Services,entry:Connection,user:Identity|null,input:unknown,room:string,origin:string,send?:Sender):Promise<Outcome> {
  let upstream:number|undefined
  const watched:Sender=async(url,options)=>{
    const response=await (send??sendRequest)(url,options)
    if(!response.ok) upstream=response.status
    return response
  }
  const started=Date.now()
  const done=(value:{data:unknown}|{problem:Problem;status?:number},size=0)=>({...value,at:Date.now(),size})
  try {
    const response=await execute(services,entry,user,input,room,origin,watched)
    if(response.ok) {
      const text=await response.text()
      return done({data:JSON.parse(text)},text.length)
    }
    switch(response.status) {
      case 400: return done({problem:'input_mismatch'})
      case 401: return done({problem:'oauth_required'})
      case 403: return done({problem:'provider_account'})
      // Both protocols give up after about nine seconds.
      case 502: return done(Date.now()-started>8500?{problem:'timeout'}:{problem:'provider_error',status:upstream})
      default: return done({problem:'unavailable'})
    }
  } catch {
    return done({problem:'unavailable'})
  }
}

function remember(key:string,entry:{started:number;result:Promise<Outcome>;done?:Outcome}) {
  answers.delete(key)
  answers.set(key,entry)
  let bytes=0
  for(const item of answers.values()) bytes+=item.done?.size??0
  for(const [old,item] of answers) {
    if(answers.size<=cached.entries&&bytes<=cached.bytes) break
    bytes-=item.done?.size??0
    answers.delete(old)
  }
}

/** Repeats within a few seconds share one call, so a popular page cannot flood the service behind it. */
function shared(key:string,fresh:boolean,run:()=>Promise<Outcome>):Promise<Outcome> {
  const hit=answers.get(key),now=Date.now()
  if(hit?.done) {
    const age='problem' in hit.done?cached.failure:fresh?cached.fresh:cached.answer
    if(now-hit.done.at<age) return Promise.resolve(hit.done)
  } else if(hit&&now-hit.started<cached.wait) {
    let timer:ReturnType<typeof setTimeout>
    const late=new Promise<Outcome>(resolve=>{timer=setTimeout(()=>resolve({problem:'timeout',at:Date.now(),size:0}),cached.wait)})
    return Promise.race([hit.result,late]).finally(()=>clearTimeout(timer))
  }
  const entry:{started:number;result:Promise<Outcome>;done?:Outcome}={started:now,result:run()}
  remember(key,entry)
  return entry.result.then(done=>{
    entry.done=done
    if(answers.get(key)===entry) remember(key,entry)
    return done
  })
}

const explain={
  not_linked:[403,'这件作品还没有授权使用这个连接器。'],
  forbidden:[403,'你没有查看这份数据的权限。'],
  gone:[404,'这个连接器已经删除。请换一个操作，或删掉这一块。'],
  writes_data:[403,'这个操作可能会改动数据，不能自动执行。'],
  oauth_required:[401,'连接器的授权过期了。请添加它的人在左侧栏的「连接器」里重新授权。'],
  provider_account:[403,'添加这个连接器用的账户已经不能再用了。请换一个操作。'],
  input_mismatch:[400,'这一块填的内容和连接器现在要求的不一致。请在设置里重新填。'],
  timeout:[504,'外部服务太久没有回应。'],
  provider_error:[502,'外部服务返回了错误。'],
  shape:[422,'返回的内容和这一块的设置对不上。'],
  unavailable:[503,'暂时读不到数据。'],
} as const
function upstreamMessage(status?:number) {
  if(status===401||status===403) return '外部服务不接受这个连接器的凭证。'
  if(status===404) return '外部服务没有找到要查的内容。'
  if(status===429) return '外部服务说请求太频繁，请稍后再试。'
  return status?'外部服务返回了错误，代码 '+status+'。':undefined
}
function refuse(error:keyof typeof explain,extra:{message?:string;source?:string;label?:string;of?:string;fix?:string[]}={}) {
  const [status,message]=explain[error]
  return json({error,...extra,message:extra.message??message},status)
}

/** The draft or the public copy, read with the caller's own permission. */
async function workOf(scope:RequestScope) {
  const {services,id,reader,req,headers}=scope
  const path=(reader?'/api/p/':'/api/rooms/')+id
  const response=await services.rooms.dispatch(id,'read',new Request(new URL(path,req.url),{headers}))
  if(!response.ok) return response.status
  const body=await response.json() as {draft?:unknown}
  return parseProject(reader?body:body.draft)??404
}

function liveIn(project:Project,id:string) {
  if(project.kind!=='document') return
  try {
    const {blocks}=describeNative(project) as {blocks?:unknown}
    return reviewBlocks(blocks).find((block):block is Live=>block.type==='live'&&block.id===id)
  } catch {return}
}

/** Who may see the answer of this operation in this work, and what a person here could do about a refusal. */
async function access(scope:RequestScope,db:NonNullable<Services['db']>,entry:Connection) {
  const {user,id,reader}=scope
  const member=await authorization(db,user,'room',id)
  const link=await db.one<{audience:'team'|'public'}>('SELECT audience FROM links WHERE room=? AND connection=?',id,entry.id)
  // An assistant reads an account only as its owner ticked, even one shown to the space. What anyone may open stays open.
  const program=!!user?.scope&&!!entry.service
  const withheld=program&&!(reader&&link?.audience==='public')&&!lent(entry.owner,JSON.parse(entry.contract) as Contract,user!)
  const own=user&&(!user.scope||program&&!withheld)?await db.one(
    'SELECT 1 AS found FROM personal_links WHERE room=? AND connection=? AND person=?',id,entry.id,user.id):null
  const audience=own?'personal' as const:link?.audience
  const inside=!!member&&member.workspace===entry.workspace
  // A public link of a connected account lasts only while its owner still shares it with that space.
  const allowed=!withheld&&(!!own&&entry.owner===user!.id||!!link&&(link.audience==='public'&&reader&&(!entry.service||!!entry.workspace)||inside))
  const fix:('personal'|'team'|'public')[]=[]
  if(!allowed&&!reader&&user&&(await scope.meta())?.canEdit) {
    if(!entry.workspace) { if(entry.owner===user.id&&!user.scope) fix.push('personal') }
    else if(inside&&editable(member.role)&&!link) {
      fix.push('team')
      if(!user.scope&&(entry.owner===user.id||member.role==='owner')) fix.push('public')
    }
  }
  const linked=!!link||!!await db.one('SELECT 1 AS found FROM personal_links WHERE room=? AND connection=?',id,entry.id)
  return {allowed,audience,fix:withheld?[]:fix,linked,withheld}
}

/** The answer behind one live block. The block in the saved work fixes the operation and its input,
 * so a viewer can ask only the question the author wrote, and no manifest entry opens free calls. */
export async function liveBlock(scope:RequestScope,blockId:string,send?:Sender) {
  const {user,id,reader,req,services}=scope,{db,cipher}=services
  if(!db||!cipher) return unavailable()
  const {fresh}=await payload(req)
  const project=await workOf(scope)
  if(typeof project==='number') return project===410?gone():project===404?missing():forbidden()
  const block=liveIn(project,blockId)
  if(!block) return missing()
  const of=signature(block)
  const stored=await db.one<Connection>('SELECT * FROM connections WHERE id=?',block.connection)
  if(!stored) return refuse('gone',{of})
  const entry=stored.service?await placed(db,stored,await spaceOfWork(db,id)):stored
  const {allowed,audience,fix,linked,withheld}=await access(scope,db,entry)
  if(!allowed) {
    const why=withheld?'账号主人没有把这一项交给 AI 助手，这块数据读不了。':!linked?reader?'作者还没有向读者开放这份数据。':undefined
      :!entry.workspace?'这份数据用的是作者的个人连接器，只有作者本人能看。'
      :reader?'这份数据只给空间成员看。':'草稿里的这份数据只给空间成员看。'
    return refuse(linked||withheld?'forbidden':'not_linked',{of,message:why,...fix.length&&{fix}})
  }
  const contract=JSON.parse(entry.contract) as {method?:string;reads?:boolean;title?:string;tool?:string}
  // A connected account is named by its service and what it does, not by the call name or a paragraph about it.
  const from=entry.service?await db.one<{name:string;service:string}>('SELECT name,service FROM services WHERE id=?',entry.service):null
  const source=from?.name??entry.name,label=(entry.service?contract.title:entry.description)||undefined
  if(readiness(contract.method,contract.reads)!=='yes') return refuse('writes_data',{of,source,label})
  const origin=new URL(req.url).origin
  // The sealed settings change with every new credential, so an old answer never outlives its token.
  const calendar=from?.service==='googlecalendar'?contract.tool:undefined,input=calendar?resolvePeriod(block.input):block.input
  const outcome=await shared([entry.id,entry.config,JSON.stringify(input)].join('\n'),fresh===true,
    ()=>ask(services,entry,user,input,id,origin,send))
  if('problem' in outcome) return refuse(outcome.problem,{of,source,label,message:upstreamMessage(outcome.status)})
  const data=unwrap(outcome.data,contract.method)
  const shown=(calendar&&block.view==='table'&&!block.fields?agenda(calendar,data,input):undefined)??shape(data,block)
  if('problem' in shown) return refuse('shape',{of,source,label,message:shown.problem})
  return json({shown,at:outcome.at,source,label,of,...!reader&&{audience}})
}
