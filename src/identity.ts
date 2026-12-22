import { projectOrder } from './order'
import type { Access, Database, Role, Statement } from './platform'
import { digest, forbidden, json, randomCode } from './http'

/** `pass` names the credential in use: a session, or a program's key. `email` is set once the address is proven. */
export type Identity = { id:string; name:string; active:string; scope:string|null; pass:string; expires?:number; preview?:string; agent?:string; email?:string }
export type Resource = { workspace:string; role:Role; projectId:string }
export const editable = (role?:Role) => role === 'owner' || role === 'edit'
export const accessFor = (role:Role):Access => role === 'owner' ? 'edit' : role
export const bearer = (request:Request) => /^Bearer ([\w-]{1,256})$/i.exec(request.headers.get('Authorization') || '')?.[1]

/** A program's key or a draft preview. Undefined leaves the request to the browser session, see session.ts. */
export async function identifyKey(db:Database, request:Request):Promise<Identity|null|undefined> {
  const key = bearer(request)
  const agent = key&&/^ink_[\w-]{43}$/.test(key)
  const room=/^\/api\/rooms\/([a-f0-9-]{36})(?:\/|$)/.exec(new URL(request.url).pathname)?.[1]
  const preview=!key&&room&&request.headers.get('Cookie')?.match(/(?:^|;\s*)ink_review=([\w-]{43})(?:;|$)/)?.[1]
  if(preview&&room) {
    return db.one<Identity>(`SELECT people.id,people.name,people.active,p.workspace AS scope,p.id AS pass,
      b.room AS preview,MIN(p.expires,b.expires) AS expires FROM browser_previews b JOIN passes p ON p.id=b.parent
      JOIN people ON people.id=p.person WHERE b.digest=? AND b.room=? AND p.purpose='agent'
      AND b.expires>unixepoch() AND p.expires>unixepoch()`,await digest(preview),room)
  }
  if(!agent) return
  return db.one<Identity>("SELECT people.id,name,active,workspace AS scope,passes.id AS pass,expires,passes.label AS agent FROM passes JOIN people ON people.id=person WHERE digest=? AND purpose='agent' AND expires>unixepoch()",
    await digest(key))
}

export function authorization(db: Database, user:Identity|null, kind:'room'|'project'|'workspace', id:string) {
  if(!user || !id) return null
  if(user.preview&&(kind!=='room'||user.preview!==id))return null
  const condition = kind === 'room' ? 'p.id=(SELECT project FROM artifacts WHERE id=?)'
    : kind === 'project' ? 'p.id=?' : 'p.workspace=?'
  return db.one<Resource>('SELECT p.workspace, m.role, p.id AS projectId FROM members m JOIN projects p ON p.workspace=m.workspace WHERE m.person=? AND '+
    condition+' AND (? IS NULL OR m.workspace=?) ORDER BY p.created,p.rowid LIMIT 1',user.id,id,user.scope,user.scope)
}

// Issue a path-bound browser session. It inherits current permissions and dies with the parent grant.
export async function preparePreview(db:Database,user:Identity|null,request:Request,id:string) {
  if(!user?.scope||user.preview||!bearer(request)||!await authorization(db,user,'room',id)) return forbidden()
  const code=randomCode(),seconds=1200
  await db.batch([
    ['DELETE FROM browser_previews WHERE expires<=unixepoch()'],
    ['INSERT INTO browser_previews(digest,room,parent,expires) VALUES(?,?,?,unixepoch()+?)',await digest(code),id,user.pass,seconds],
  ])
  const header='ink_review='+code+'; HttpOnly; SameSite=Strict; Path=/api/rooms/'+id+'; Max-Age='+seconds+
    (request.url.startsWith('https:')?'; Secure':'')
  return json({seconds},201,{'Set-Cookie':header})
}

export async function issue(person:string, purpose:'agent'|'join'|'transfer', name:string, scope:string|null=null) {
  const lifetime={agent:30*86400,join:86400,transfer:600}[purpose]
  const code=(purpose==='agent'?'ink_':'')+randomCode()
  const id=crypto.randomUUID()
  const command:Statement=['INSERT INTO passes(id,digest,person,workspace,purpose,label,expires) VALUES (?,?,?,?,?,?,unixepoch()+?)',
    id,await digest(code),person,scope,purpose,name,lifetime]
  return {id,code,command,lifetime}
}

export async function accountInfo(db:Database, user:Identity) {
  const projects=await db.all<{id:string;name:string;spaceName:string;workspace:string;role:Role}>(
    'SELECT p.id,p.name,w.id AS workspace,w.name AS spaceName,m.role FROM members m JOIN workspaces w ON m.workspace=w.id JOIN projects p ON p.workspace=w.id WHERE m.person=? AND (? IS NULL OR m.workspace=?) ORDER BY w.created,w.rowid,'+projectOrder,
    user.id,user.scope,user.scope)
  const workspaces=Array.from(new Set(projects.map(row=>row.workspace))).map(id=>{
    const {spaceName:name,role}=projects.find(row=>row.workspace===id)!
    return {id,name,role,projects:projects.filter(row=>row.workspace===id).map(({id,name})=>({id,name}))}
  })
  const activeProject = projects.find(p=>p.id===user.active)?.id ?? projects[0]?.id
  // A program's key does not learn its owner's address.
  const contact=user.scope?{}:{email:user.email,temporary:!user.email}
  return {user:{id:user.id,name:user.name,...contact},activeProject,workspaces}
}
export async function currentProject(db:Database,user:Identity, override?: string|null) {
  if(override) return authorization(db,user,'project',override)
  return await authorization(db,user,'project',user.active) ??
    authorization(db,user,'project',(await accountInfo(db,user)).activeProject ?? '')
}
