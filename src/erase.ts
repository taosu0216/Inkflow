import { leaving, retryRevocations } from './connect/revoke'
import type { Identity } from './identity'
import type { BlobStore, Database, Statement } from './platform'
import type { Services } from './services'
import type { Disconnect } from './spaces'

type Held = { id: string; name: string; role: string; members: number; owners: number; works: number }

/** Alone in a space: it goes with the account. Only owner of a shared one: hand it over first. Else: leave. */
export async function erasurePlan(db: Database, person: string) {
  const held = await db.all<Held>('SELECT w.id,w.name,m.role,(SELECT COUNT(*) FROM members x WHERE x.workspace=w.id) AS members,' +
    "(SELECT COUNT(*) FROM members o WHERE o.workspace=w.id AND o.role='owner' AND o.person<>m.person) AS owners," +
    '(SELECT COUNT(*) FROM artifacts a JOIN projects p ON p.id=a.project WHERE p.workspace=w.id) AS works ' +
    'FROM members m JOIN workspaces w ON w.id=m.workspace WHERE m.person=? ORDER BY w.created,w.rowid', person)
  const brief = ({ id, name, works }: Held) => ({ id, name, works })
  return {
    remove: held.filter(space => space.members === 1).map(brief),
    blocked: held.filter(space => space.members > 1 && space.role === 'owner' && !space.owners).map(brief),
    leave: held.filter(space => space.members > 1 && (space.role !== 'owner' || space.owners)).map(brief),
  }
}

const inList = 'IN (SELECT value FROM json_each(?))'

/** A room is emptied before its rows go: a public page reads its room without asking the database. */
export async function emptyRooms(services: Services, request: Request, rooms: string[]) {
  for (let start = 0; start < rooms.length; start += 5) {
    await Promise.all(rooms.slice(start, start + 5).map(async id => {
      const response = await services.rooms.dispatch(id, 'destroy', new Request(new URL('/api/rooms/' + id + '/destroy', request.url),
        { method: 'POST', headers: { 'x-inkflow-internal': '1' } }))
      // A work listed here but never created has no room to empty.
      if (!response.ok && response.status !== 404) throw new Error('A work could not be removed')
    }))
  }
}

/** Files are stored by content. Only those no other work holds may go. */
export async function ownFiles(db: Database, list: string) {
  return (await db.all<{ hash: string }>('SELECT DISTINCT hash FROM work_files f WHERE room ' + inList +
    ' AND NOT EXISTS(SELECT 1 FROM work_files other WHERE other.hash=f.hash AND other.room NOT ' + inList + ')', list, list)).map(row => row.hash)
}

/** Everything the database holds about these works. */
export const roomRows = (list: string): Statement[] => ['work_text WHERE id ', 'work_files WHERE room ', 'mentions WHERE room ', 'links WHERE room ',
  'personal_links WHERE room ', 'activity WHERE room ', 'browser_previews WHERE room ', 'pins WHERE room ', 'artifacts WHERE id ']
  .map(table => ['DELETE FROM ' + table + inList, list])

/** Says whether every stored file is gone. */
export async function purgeStored(storage: BlobStore, rooms: string[], hashes: string[]) {
  const results = await Promise.allSettled([...rooms.map(id => storage.purge('artifacts/' + id + '/')), ...hashes.map(hash => storage.purge('assets/' + hash + '.'))])
  return results.every(result => result.status === 'fulfilled')
}

/**
 * Rooms are emptied first: a public page reads its room without asking the database. Every step can be
 * repeated, so a failure half way leaves an account that can simply be deleted again.
 */
export async function erase(services: Services, request: Request, user: Identity, disconnect: Disconnect) {
  const db = services.db!, person = user.id
  const first = await erasurePlan(db, person)
  if (first.blocked.length) return first.blocked
  const closing = JSON.stringify(first.remove.map(space => space.id))
  // Accounts held outside this database go first: what is left of them could still be used.
  await services.gateway?.forget(person)
  // Nobody may join a space while it is being removed.
  await db.batch([
    ["DELETE FROM passes WHERE purpose='join' AND workspace " + inList, closing],
    ['DELETE FROM invitations WHERE workspace ' + inList, closing],
  ])
  const plan = await erasurePlan(db, person)
  if (plan.blocked.length) return plan.blocked
  const spaces = JSON.stringify(plan.remove.map(space => space.id))
  const rooms = (await db.all<{ id: string }>('SELECT a.id FROM artifacts a JOIN projects p ON p.id=a.project WHERE p.workspace ' + inList, spaces)).map(row => row.id)
  await emptyRooms(services, request, rooms)
  const list = JSON.stringify(rooms)
  const files = await ownFiles(db, list)
  const ofSpaces = (sql: string): Statement => [sql + inList, spaces]
  const ofPerson = (sql: string): Statement => [sql, person]
  // Their approvals at other services are taken back after they are gone, from the little which is kept for that.
  const origin = new URL(request.url).origin, later = await leaving(services, person, origin)
  await db.batch([
    ...roomRows(list),
    ...later,
    ofSpaces('DELETE FROM service_spaces WHERE workspace '),
    ofSpaces('DELETE FROM connections WHERE workspace '), ofSpaces('DELETE FROM agent_logins WHERE workspace '),
    ofSpaces('DELETE FROM passes WHERE workspace '), ofSpaces('DELETE FROM invitations WHERE workspace '),
    ofSpaces('DELETE FROM projects WHERE workspace '), ofSpaces('DELETE FROM members WHERE workspace '),
    ofSpaces('DELETE FROM workspaces WHERE id '),
    // What is left belongs to the person, not to a space: keys, grants, connections they added anywhere.
    ofPerson('DELETE FROM personal_links WHERE person=?'), ofPerson('DELETE FROM mentions WHERE person=?'),
    ofPerson('DELETE FROM pins WHERE person=?'), ofPerson('UPDATE artifacts SET deletedBy=NULL WHERE deletedBy=?'),
    ofPerson('DELETE FROM connections WHERE owner=?'), ofPerson('DELETE FROM services WHERE owner=?'),
    ofPerson('DELETE FROM service_requests WHERE owner=?'), ofPerson('DELETE FROM direct_accounts WHERE owner=?'),
    ofPerson('DELETE FROM oauth_grants WHERE owner=?'),
    ofPerson('DELETE FROM agent_logins WHERE person=?'), ofPerson('DELETE FROM invitations WHERE inviter=?'),
    ofPerson('DELETE FROM members WHERE person=?'), ofPerson('DELETE FROM passes WHERE person=?'),
    ofPerson('DELETE FROM sessions WHERE userId=?'), ofPerson('DELETE FROM accounts WHERE userId=?'),
    ['DELETE FROM verifications WHERE instr(identifier,(SELECT email FROM people WHERE id=?))>0', person],
    ofPerson('DELETE FROM people WHERE id=?'),
  ])
  // At once if the services answer quickly, without keeping the person waiting. The timer does the rest.
  if (later.length) await Promise.race([retryRevocations(services, origin).catch(() => {}), new Promise(done => setTimeout(done, 3000))])
  for (const { id } of [...plan.remove, ...plan.leave]) await disconnect(id, person)
  // The account is gone. A file that cannot be removed now is unreachable, so it does not undo that.
  if (services.storage && !await purgeStored(services.storage, rooms, files)) console.error('Some stored files of a deleted account remain')
  return []
}
