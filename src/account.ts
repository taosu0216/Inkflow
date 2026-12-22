import { accountInfo, authorization, currentProject, editable, issue, type Identity } from './identity'
import { digest, forbidden, invalid, json, label, missing, payload } from './http'
import { throttle } from './limits'
import { notices } from './mentions'
import { between, place, projectKey, projectOrder, workOrder, type Placed } from './order'
import type { Database, RoomSummary, Statement } from './platform'
import type { Services } from './services'
import { endSession, expired, openSession, unconfigured, withCookies } from './session'
import { ensureSpace, leave, makeSpace, spaceInvitations, transferOwner } from './spaces'
import { purgeExpired, trash } from './trash'

const uuid = () => crypto.randomUUID()

/** Someone who has not signed in still gets an account, so that saving works the first time. */
async function newSession(services:Services, req:Request, name:string) {
  if(!services.auth) return unconfigured()
  const slow=await throttle(services,req,'account',[['ip',30,3600],['ip',100,86400]])
  if(slow) return slow
  const db=services.db!, person=uuid(), {project,create}=makeSpace(person,'个人空间','我的作品')
  await db.batch([['INSERT INTO people(id,name,active) VALUES(?,?,?)',person,name,project],...create])
  const opened=await openSession(services,req,person)
  const me={id:person,name,active:project,scope:null,pass:opened.id}
  return withCookies(json(await accountInfo(db,me),201),opened.cookies)
}

async function transfer(services:Services, req:Request, code:unknown, current:Identity|null) {
  if(typeof code!=='string' || code.length!==43) return invalid()
  if(!services.auth) return unconfigured()
  const slow=await throttle(services,req,'transfer',[['ip',20,600]])
  if(slow) return slow
  const owner=await services.db!.one<{person:string}>("DELETE FROM passes WHERE purpose='transfer' AND digest=? AND expires>unixepoch() RETURNING person",await digest(code))
  if(!owner) return forbidden()
  // The browser moves to the new session, so the one it leaves ends.
  if(current&&!current.scope) await endSession(services.db!,current.id,current.pass)
  return withCookies(json({ok:true}),(await openSession(services,req,owner.person)).cookies)
}

async function join(db:Database,user:Identity,code:unknown) {
  if(typeof code!=='string'||code.length!==43) return invalid()
  const invite=await db.one<{workspace:string;role:string}>(
    "DELETE FROM passes WHERE purpose='join' AND digest=? AND expires>unixepoch() AND person<>? RETURNING workspace,label AS role",
    await digest(code),user.id)
  if(!invite) return forbidden()
  await db.batch([
    ['INSERT OR IGNORE INTO members(workspace,person,role) VALUES (?,?,?)',invite.workspace,user.id,invite.role],
    ['UPDATE people SET active=(SELECT id FROM projects WHERE workspace=? ORDER BY rowid LIMIT 1) WHERE id=?',invite.workspace,user.id],
  ])
  return json({ok:true,workspace:invite.workspace})
}

/** The words around a match, so a result explains itself. */
function around(body:string,query:string) {
  const at=body.toLowerCase().indexOf(query.toLowerCase())
  if(at<0) return
  const start=Math.max(0,at-24)
  return (start?'…':'')+body.slice(start,at+query.length+60).replace(/[\s#|*`>-]+/g,' ').trim()+(at+query.length+60<body.length?'…':'')
}

export async function searchRooms(db:Database,user:Identity,query:string,project?:string|null) {
  // D1 limits a LIKE pattern to 50 bytes, about 16 Chinese characters. A plain substring has no such limit.
  const word=query.toLowerCase()
  const found=await db.all<RoomSummary&{body:string|null}>(
    'SELECT a.id, a.project AS projectId,a.title,a.kind,a.updated AS updatedAt,a.revision,a.publication AS publishedRevision,t.body '+
    'FROM artifacts a JOIN projects p ON p.id=a.project JOIN members m ON p.workspace=m.workspace LEFT JOIN work_text t ON t.id=a.id WHERE m.person=? AND a.deleted IS NULL '+
    'AND (? IS NULL OR m.workspace=?) AND (? IS NULL OR a.project=?) AND (instr(lower(a.title),?)>0 OR instr(lower(t.body),?)>0) '+
    'ORDER BY instr(lower(a.title),?)>0 DESC, a.updated DESC LIMIT 50',
    user.id,user.scope,user.scope,project||null,project||null,word,word,word)
  return found.map(({body,...room})=>({...room,...(body&&around(body,query)?{excerpt:around(body,query)}:{})}))
}

/** `space` takes a whole space, and `beside` the space that this work is in. Both list enough for a directory of it. */
export async function listRooms(db:Database,user:Identity,project?:string|null,space?:string|null,beside?:string|null) {
  return db.all<RoomSummary>(
    'SELECT a.id, a.project AS projectId,a.title,a.kind,a.updated AS updatedAt,a.revision,a.publication AS publishedRevision'+
    // A directory also says what this person pinned.
    (space||beside?',(SELECT position FROM pins WHERE pins.room=a.id AND pins.person=m.person) AS pin':'')+
    ' FROM artifacts a JOIN projects p ON p.id=a.project JOIN members m ON p.workspace=m.workspace WHERE m.person=? AND a.deleted IS NULL '+
    'AND (? IS NULL OR m.workspace=?) AND (? IS NULL OR a.project=?) AND (? IS NULL OR p.workspace=?) '+
    'AND (? IS NULL OR p.workspace=(SELECT q.workspace FROM artifacts b JOIN projects q ON q.id=b.project WHERE b.id=?)) '+
    // A directory keeps the order people gave it. A plain list is what changed last.
    'ORDER BY '+(space||beside?workOrder:'a.updated DESC')+' LIMIT ?',
    user.id,user.scope,user.scope,project||null,project||null,space||null,space||null,beside||null,beside||null,space||beside?1000:250)
}

export async function indexRoom(db:Database,meta:RoomSummary) {
  await db.run('INSERT INTO artifacts(id,project,title,kind,revision,publication,updated) VALUES(?,?,?,?,?,?,?) '+
    'ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,revision=excluded.revision,publication=excluded.publication,updated=excluded.updated '+
    'WHERE artifacts.revision<=excluded.revision',
    meta.id,meta.projectId,meta.title,meta.kind,meta.revision,meta.publishedRevision,meta.updatedAt)
}

/** A pin is one person's own. New ones join at the end; `before` moves one among them. */
async function pin(db:Database,user:Identity,id:string,method:string,before:unknown) {
  if(method==='DELETE') {
    await db.run('DELETE FROM pins WHERE person=? AND room=?',user.id,id)
    return json({pinned:false})
  }
  if(user.preview||!await authorization(db,user,'room',id)) return forbidden()
  const others=await db.all<Placed>('SELECT room AS id,position FROM pins WHERE person=? AND room<>? ORDER BY position',user.id,id)
  await db.run('INSERT OR IGNORE INTO pins(person,room,position) VALUES(?,?,?)',user.id,id,between(others.at(-1)?.position??''))
  if(before!==undefined) await place(db,(position,room)=>['UPDATE pins SET position=? WHERE person=? AND room=?',position,user.id,room],others,id,before)
  return json({pinned:true})
}

type Options={services:Services; user:Identity|null; disconnect:(workspace:string,subject:string)=>Promise<void>}
export async function account(req:Request,{services,user,disconnect}:Options):Promise<Response> {
  const db=services.db!
  const url=new URL(req.url)
  const {method}=req
  const [, ,route, id, resource, target] = url.pathname.split('/')
  const data=await payload(req)
  const name=label(data.name)
  if(route==='session'&&method==='POST'&&!id&&!user&&!req.headers.has('Authorization')) {
    return newSession(services,req,name || '创作者')
  }
  if(route==='session'&&id==='transfer'&&method==='POST'&&data.code!==undefined) return transfer(services,req,data.code,user)
  if(!user) return forbidden()
  if(route==='session'&&!id&&(method==='GET'||method==='POST')) {
    let info=await accountInfo(db,user)
    if(!info.workspaces.length&&!user.scope) {
      await ensureSpace(db,user.id)
      info=await accountInfo(db,user)
    }
    return json(info)
  }
  if(route==='rooms'&&method==='GET'&&!id) {
    const query=url.searchParams.get('q')?.trim(), project=url.searchParams.get('project')
    if(query&&query.length>100) return invalid('搜索内容最多 100 个字。')
    const space=url.searchParams.get('workspace'), beside=url.searchParams.get('beside')
    if(space||beside) services.later?.(purgeExpired(services,req))
    return json({rooms:query?await searchRooms(db,user,query,project):await listRooms(db,user,project,space,beside)})
  }
  if(route==='projects'&&method==='POST'&&!id) {
    if(!name||typeof data.workspace!=='string') return invalid()
    const space=await authorization(db,user,'workspace',data.workspace)
    if(!editable(space?.role)) return forbidden()
    const projectId=uuid()
    const commands:Statement[]=[['INSERT INTO projects(id,name,workspace) VALUES(?,?,?)',projectId,name,data.workspace]]
    if(!user.scope) commands.push(['UPDATE people SET active=? WHERE id=?',projectId,user.id])
    await db.batch(commands)
    return json({id:projectId,name},201)
  }
  if(route==='projects'&&id&&resource==='position'&&method==='PUT') {
    const selected=await authorization(db,user,'project',id)
    if(!editable(selected?.role)) return forbidden()
    const others=await db.all<Placed>('SELECT p.id,p.position FROM projects p WHERE p.workspace=? AND p.id<>? ORDER BY '+projectOrder,selected!.workspace,id)
    await place(db,projectKey,others,id,data.before)
    return json({id})
  }
  if(route==='projects'&&id&&!resource&&method==='PATCH') {
    if(!name) return invalid()
    const selected=await authorization(db,user,'project',id)
    if(!editable(selected?.role)) return forbidden()
    await db.run('UPDATE projects SET name=? WHERE id=?',name,id)
    return json({id,name})
  }
  // Workspace keys can author content, but cannot mint accounts, keys or invitations.
  if(user.scope) return forbidden()
  if(route==='projects'&&id&&!resource&&method==='DELETE') {
    const selected=await authorization(db,user,'project',id)
    if(!editable(selected?.role)) return forbidden()
    // Deleted works do not keep a project. Restored, they come back in the first one that is left.
    await db.run('UPDATE artifacts SET project=(SELECT p.id FROM projects p WHERE p.workspace=? AND p.id<>? ORDER BY '+projectOrder+' LIMIT 1) '+
      'WHERE project=? AND deleted IS NOT NULL AND NOT EXISTS(SELECT 1 FROM artifacts WHERE project=? AND deleted IS NULL) '+
      'AND EXISTS(SELECT 1 FROM projects p WHERE p.workspace=? AND p.id<>?)',selected!.workspace,id,id,id,selected!.workspace,id)
    // One statement checks and removes, so nothing can arrive in between. A space without a project would vanish.
    const removed=await db.run('DELETE FROM projects WHERE id=? AND NOT EXISTS(SELECT 1 FROM artifacts WHERE project=?) '+
      'AND EXISTS(SELECT 1 FROM projects o WHERE o.workspace=projects.workspace AND o.id<>projects.id)',id,id)
    return removed?json({deleted:true}):json({error:'conflict',message:'只能删除空项目，空间里也至少要留一个项目。'},409)
  }
  if(route==='session') {
    if(!id&&method==='DELETE') {
      await endSession(db,user.id,user.pass)
      await Promise.all((await accountInfo(db,user)).workspaces.map(space=>disconnect(space.id,user.id+':'+user.pass)))
      return withCookies(json({ok:true}),expired(req))
    }
    if(!id&&method==='PATCH') {
      if(name) await db.run('UPDATE people SET name=? WHERE id=?',name,user.id)
      if(typeof data.activeProject==='string') {
        const project=await authorization(db,user,'project',data.activeProject)
        if(!project) return forbidden()
        await db.run('UPDATE people SET active=? WHERE id=?',project.projectId,user.id)
        return json(await accountInfo(db,{...user,active:project.projectId,name:name??user.name}))
      }
      if(!name) return invalid()
      return json(await accountInfo(db,{...user,name}))
    }
    if(id==='transfer'&&method==='POST') {
      const pass=await issue(user.id,'transfer','登录')
      await db.batch([["DELETE FROM passes WHERE person=? AND purpose='transfer'",user.id],pass.command])
      return json({code:pass.code,seconds:pass.lifetime},201)
    }
    if(id==='join'&&method==='POST') return await throttle(services,req,'join',[['ip',30,600]]) ?? join(db,user,data.code)
  }
  if(route==='mentions') return notices(db,user,method,id)
  if(route==='pins'&&id&&!resource&&(method==='PUT'||method==='DELETE')) return pin(db,user,id,method,data.before)
  if(route==='trash'&&!resource) return trash(services,req,user,id)
  if(route==='workspaces') {
    if(!id&&method==='POST') {
      if(!name) return invalid()
      const {create,workspace,project}=makeSpace(user.id,name,'第一个项目')
      await db.batch([...create,['UPDATE people SET active=? WHERE id=?',project,user.id]])
      return json({id:workspace,name,project},201)
    }
    const space=await authorization(db,user,'workspace',id)
    if(!space) return forbidden()
    if(resource==='members'&&method==='GET') {
      // An address is not shown to other members. Whether it exists matters when handing a space over.
      const members=await db.all('SELECT p.id,p.name,m.role,p.email IS NULL AS temporary FROM people p JOIN members m ON p.id=m.person WHERE m.workspace=? ORDER BY m.rowid',id)
      return json({members})
    }
    if(resource==='tokens') {
      if(method==='GET') return json({tokens:await db.all("SELECT id,label,expires FROM passes WHERE person=? AND workspace=? AND purpose='agent' AND expires>unixepoch()",user.id,id)})
      if(method==='POST') {
        const pass=await issue(user.id,'agent',name||'Agent',id)
        await db.run(...pass.command)
        return json({id:pass.id,token:pass.code,seconds:pass.lifetime},201)
      }
      if(method==='DELETE'&&target) {
        const removed=await db.run("DELETE FROM passes WHERE person=? AND workspace=? AND purpose='agent' AND id=?",user.id,id,target)
        if(!removed) return missing()
        await disconnect(id,user.id+':'+target)
        return json({revoked:true})
      }
    }
    if(resource==='members'&&target===user.id&&method==='DELETE') return leave(db,user,id,disconnect)
    if(space.role!=='owner') return forbidden()
    if(resource==='owner'&&method==='POST') return transferOwner(services,req,user,id,data.person,disconnect)
    if(resource==='emails') return spaceInvitations(req,services,user,id,target,data)
    if(!resource&&method==='PATCH'&&name) {
      await db.run('UPDATE workspaces SET name=? WHERE id=?',name,id)
      return json({id,name})
    }
    if(resource==='invitations'&&method==='POST') {
      if(data.role!=='read'&&data.role!=='comment'&&data.role!=='edit') return invalid()
      const invitation=await issue(user.id,'join',data.role,id)
      await db.run(...invitation.command)
      return json({id:invitation.id,code:invitation.code,seconds:invitation.lifetime},201)
    }
    if(resource==='invitations'&&method==='GET') {
      return json({invitations:await db.all("SELECT id,label AS role,expires FROM passes WHERE workspace=? AND purpose='join' AND expires>unixepoch()",id)})
    }
    if(resource==='invitations'&&method==='DELETE'&&target) {
      const removed=await db.run("DELETE FROM passes WHERE id=? AND purpose='join' AND workspace=?",target,id)
      return removed?json({revoked:true}):missing()
    }
    if(resource==='members'&&target&&target!==user.id&&(method==='DELETE'||method==='PATCH')) {
      if(method==='PATCH') {
        const role=data.role
        if(role!=='read'&&role!=='comment'&&role!=='edit') return invalid()
        await db.run("UPDATE members SET role=? WHERE workspace=? AND person=? AND role<>'owner'",role,id,target)
      } else {
        await db.batch([
          // A waiting invitation to their address would let them straight back in.
          ['DELETE FROM invitations WHERE workspace=? AND email=(SELECT email FROM people WHERE id=?) AND EXISTS(SELECT 1 FROM members WHERE workspace=? AND person=? AND role<>\'owner\')',id,target,id,target],
          ["DELETE FROM members WHERE workspace=? AND person=? AND role<>'owner'",id,target],
          ['DELETE FROM passes WHERE workspace=? AND person=?',id,target],
        ])
      }
      await disconnect(id,target)
      return json({ok:true})
    }
  }
  return missing()
}
export {currentProject,makeSpace}
