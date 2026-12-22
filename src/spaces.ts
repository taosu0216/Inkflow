import { development, listedOrigin } from './auth'
import { json, invalid, forbidden, missing } from './http'
import type { Identity } from './identity'
import { throttle } from './limits'
import { deliver, letters, mailerFor } from './mail'
import type { Database, Statement } from './platform'
import type { Services } from './services'

const uuid = () => crypto.randomUUID()
export type Disconnect = (workspace: string, person: string) => Promise<void>

export function makeSpace(person: string, name: string, projectName: string) {
  const workspace = uuid(), project = uuid()
  const create: Statement[] = [
    ['INSERT INTO workspaces(id,name) VALUES(?,?)', workspace, name],
    ['INSERT INTO members(workspace,person,role) VALUES(?,?,?)', workspace, person, 'owner'],
    ['INSERT INTO projects(id,name,workspace) VALUES(?,?,?)', project, projectName, workspace],
  ]
  return { workspace, project, create }
}

/** Someone who signed up by email or Google, or left every space, gets a personal one. Safe to repeat. */
export async function ensureSpace(db: Database, person: string) {
  if (await db.one('SELECT 1 AS found FROM members WHERE person=?', person)) return
  const workspace = uuid(), project = uuid()
  await db.batch([
    ["INSERT INTO workspaces(id,name) SELECT ?,'个人空间' WHERE NOT EXISTS(SELECT 1 FROM members WHERE person=?)", workspace, person],
    ["INSERT INTO members(workspace,person,role) SELECT id,?,'owner' FROM workspaces WHERE id=?", person, workspace],
    ["INSERT INTO projects(id,name,workspace) SELECT ?,'我的作品',id FROM workspaces WHERE id=?", project, workspace],
    ['UPDATE people SET active=? WHERE id=? AND EXISTS(SELECT 1 FROM projects WHERE id=?)', project, person, project],
  ])
}

export async function countWorks(db: Database, person: string) {
  return (await db.one<{ works: number }>('SELECT COUNT(*) AS works FROM artifacts a JOIN projects p ON p.id=a.project JOIN members m ON m.workspace=p.workspace WHERE m.person=?', person))!.works
}

/**
 * Moves what a temporary account holds into the account its owner just proved is theirs too. One batch,
 * so it happens whole or not at all. Sign-ins and agent keys of the temporary account end here.
 */
export async function moveSpaces(db: Database, from: string, to: string, disconnect: Disconnect) {
  const spaces = await db.all<{ workspace: string }>('SELECT workspace FROM members WHERE person=?', from)
  await db.batch([
    ["UPDATE members SET role='owner' WHERE person=? AND workspace IN (SELECT workspace FROM members WHERE person=? AND role='owner')", to, from],
    ['UPDATE OR IGNORE members SET person=? WHERE person=?', to, from],
    ['DELETE FROM members WHERE person=?', from],
    ['UPDATE OR IGNORE oauth_grants SET owner=? WHERE owner=?', to, from],
    // A connector follows only if the authorization it uses came along.
    ['UPDATE OR IGNORE connections SET owner=? WHERE owner=? AND (oauth IS NULL OR oauth IN (SELECT id FROM oauth_grants WHERE owner=?))', to, from, to],
    ['UPDATE OR IGNORE services SET owner=? WHERE owner=?', to, from],
    ['UPDATE OR IGNORE direct_accounts SET owner=? WHERE owner=?', to, from],
    ['DELETE FROM service_requests WHERE owner=?', from],
    ['UPDATE OR IGNORE personal_links SET person=? WHERE person=?', to, from],
    ['UPDATE OR IGNORE mentions SET person=? WHERE person=?', to, from],
    ['UPDATE OR IGNORE pins SET person=? WHERE person=?', to, from],
    ['UPDATE artifacts SET deletedBy=? WHERE deletedBy=?', to, from],
    ['DELETE FROM agent_logins WHERE person=?', from],
    ['DELETE FROM passes WHERE person=?', from],
    ['DELETE FROM sessions WHERE userId=?', from],
  ])
  for (const { workspace } of spaces) await disconnect(workspace, from)
}

export const roleNames = { owner: '所有者', edit: '可编辑', comment: '可评论', read: '只读' }
const invitable = (role: unknown): role is 'edit' | 'comment' | 'read' => role === 'edit' || role === 'comment' || role === 'read'
export function emailAddress(value: unknown) {
  if (typeof value !== 'string' || value.length > 254) return
  const address = value.trim().toLowerCase()
  return /^[^\s@<>()[\]\\,;:"']+@[a-z0-9\u00a1-\uffff](?:[a-z0-9\u00a1-\uffff-]*[a-z0-9\u00a1-\uffff])?(?:\.[a-z0-9\u00a1-\uffff-]+)+$/.test(address) ? address : undefined
}

/** Invitations sent by email, managed by an owner of the space. */
export async function spaceInvitations(req: Request, services: Services, user: Identity, workspace: string, target: string | undefined, data: Record<string, unknown>) {
  const db = services.db!
  if (req.method === 'GET' && !target) {
    return json({ invitations: await db.all('SELECT id,email,role,expires FROM invitations WHERE workspace=? AND expires>unixepoch() ORDER BY expires DESC', workspace) })
  }
  if (req.method === 'DELETE' && target) {
    return await db.run('DELETE FROM invitations WHERE id=? AND workspace=?', target, workspace) ? json({ revoked: true }) : missing()
  }
  if (req.method !== 'POST' || target) return missing()
  // Anyone can get a temporary account, and a letter carries names its sender typed.
  if (!user.email) return invalid('绑定邮箱后才能按邮箱邀请。')
  const mailer = services.auth && mailerFor(services.auth, req)
  // The link in the letter must be one of this site's own addresses.
  const site = services.auth && (listedOrigin(services.auth, req) ?? (development(services.auth, req) ? new URL(req.url).origin : undefined))
  if (!mailer || !site) return invalid('这个站点没有配置发信，请改用邀请链接。')
  const email = emailAddress(data.email)
  if (!email || !invitable(data.role)) return invalid('请填写邮箱并选择权限。')
  const slow = await throttle(services, req, 'invite-mail', [['ip', 30, 3600], [user.id, 20, 3600], [user.id, 60, 86400], ['mail:' + email, 3, 3600]])
  if (slow) return slow
  const space = await db.one<{ name: string }>('SELECT name FROM workspaces WHERE id=?', workspace)
  if (!space) return missing()
  await db.run('DELETE FROM invitations WHERE expires<=unixepoch()')
  const invitation = await db.one<{ id: string }>('INSERT INTO invitations(id,workspace,email,role,inviter,expires) VALUES(?,?,?,?,?,unixepoch()+604800) ' +
    'ON CONFLICT(workspace,email) DO UPDATE SET role=excluded.role,inviter=excluded.inviter,expires=excluded.expires RETURNING id',
    uuid(), workspace, email, data.role, user.id)
  const letter = letters.invitation(email, user.name, space.name, roleNames[data.role], site + '/#invite=' + invitation!.id)
  if (!await deliver(mailer, letter)) return json({ error: 'unavailable', message: '邀请记下了，但信没有发出去。请稍后点「重发」。' }, 502)
  return json({ id: invitation!.id, local: !services.auth!.mail }, 201)
}

/** What the signed-in person was invited to. The proven address is the key, the id in the letter is not. */
export async function invitations(req: Request, services: Services, user: Identity | null, id?: string) {
  const db = services.db!
  const select = 'SELECT i.id,i.email,i.role,i.expires,w.name AS space,p.name AS inviter FROM invitations i JOIN workspaces w ON w.id=i.workspace JOIN people p ON p.id=i.inviter WHERE i.expires>unixepoch()'
  if (req.method === 'GET' && !id) {
    return json({ invitations: user?.email ? await db.all(select + ' AND i.email=?', user.email.toLowerCase()) : [] })
  }
  if (!id) return missing()
  const slow = await throttle(services, req, 'invitation', [['ip', 60, 600]])
  if (slow) return slow
  const found = await db.one<{ email: string; role: string; space: string; inviter: string }>(select + ' AND i.id=?', id)
  if (!found) return missing()
  const mine = !!user && !user.scope && user.email?.toLowerCase() === found.email
  // Someone who only holds the address of the invitation learns nothing about it.
  if (req.method === 'GET') return json(mine ? { mine, space: found.space, inviter: found.inviter, role: found.role } : { mine })
  if (req.method !== 'POST') return missing()
  if (!mine) return forbidden()
  await db.batch([
    ['INSERT OR IGNORE INTO members(workspace,person,role) SELECT workspace,?,role FROM invitations WHERE id=? AND email=? AND expires>unixepoch()', user.id, id, found.email],
    ['UPDATE people SET active=COALESCE((SELECT p.id FROM projects p JOIN invitations i ON i.workspace=p.workspace WHERE i.id=? ORDER BY p.rowid LIMIT 1),active) WHERE id=?', id, user.id],
    ['DELETE FROM invitations WHERE id=? AND email=?', id, found.email],
  ])
  return json({ ok: true })
}

/** An owner hands the space to a member and stays as an editor. The space never has no owner. */
export async function transferOwner(services: Services, req: Request, user: Identity, workspace: string, person: unknown, disconnect: Disconnect) {
  const db = services.db!
  if (typeof person !== 'string' || person === user.id) return invalid()
  const target = await db.one<{ temporary: number }>('SELECT p.email IS NULL AS temporary FROM members m JOIN people p ON p.id=m.person WHERE m.workspace=? AND m.person=?', workspace, person)
  if (!target) return missing()
  // A temporary account can be lost with one cleared browser, and the space with it.
  const bindable = !!services.auth && !!(mailerFor(services.auth, req) || services.auth.google && listedOrigin(services.auth, req))
  if (target.temporary && bindable) return invalid('对方还没有绑定邮箱。请先让对方绑定，再转让。')
  await db.batch([
    ["UPDATE members SET role='owner' WHERE workspace=? AND person=?", workspace, person],
    ["UPDATE members SET role='edit' WHERE workspace=? AND person=? AND EXISTS(SELECT 1 FROM members WHERE workspace=? AND person=? AND role='owner')", workspace, user.id, workspace, person],
  ])
  await Promise.all([disconnect(workspace, user.id), disconnect(workspace, person)])
  return json({ ok: true })
}

/** A member leaves. The last owner cannot, or nobody could manage the space. */
export async function leave(db: Database, user: Identity, workspace: string, disconnect: Disconnect) {
  // One statement checks and removes, so two owners leaving together cannot both succeed.
  const removed = await db.run("DELETE FROM members WHERE workspace=? AND person=? AND (role<>'owner' OR EXISTS(SELECT 1 FROM members o WHERE o.workspace=? AND o.role='owner' AND o.person<>?))",
    workspace, user.id, workspace, user.id)
  if (!removed) return json({ error: 'conflict', message: '你是唯一的所有者。请先把空间转让给别人。' }, 409)
  await db.batch([
    ['DELETE FROM passes WHERE workspace=? AND person=?', workspace, user.id],
    ['DELETE FROM agent_logins WHERE workspace=? AND person=?', workspace, user.id],
  ])
  await disconnect(workspace, user.id)
  return json({ ok: true })
}
