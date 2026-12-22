import { emptyRooms, ownFiles, purgeStored, roomRows } from './erase'
import { forbidden, json, missing } from './http'
import { authorization, editable, type Identity } from './identity'
import { tell } from './meta'
import type { RequestScope, Services } from './services'

const day = 86400
/** A deleted work can be restored for this many days, and is then cleared away. */
export const trashDays = 30
const kept = 'deleted>unixepoch()-' + trashDays * day

/** Deleting is for whoever could have made the work. A program's key, a preview and a link are not enough. */
const allowed = async ({ db }: Services, user: Identity | null, id: string) =>
  !!db && !!user && !user.scope && !user.preview && editable((await authorization(db, user, 'room', id))?.role)

export async function remove({ req, services, user, id }: RequestScope) {
  if (!await allowed(services, user, id)) return forbidden()
  // The room first: from here on nothing of the work can be read, whatever the list still says.
  const closed = await tell(services, req, id, 'delete')
  // A work listed here but never created has no room to close.
  if (!closed.ok && closed.status !== 404) return closed
  await services.db!.run('UPDATE artifacts SET deleted=unixepoch(),deletedBy=? WHERE id=? AND deleted IS NULL', user!.id, id)
  return json({ deleted: true })
}

/**
 * Takes away everything of one deleted work. Rows go last: after a failure they are still there, and this can run again.
 * A copy of the work may hold the same files, so only those no other work lists are removed from storage.
 */
async function purge(services: Services, request: Request, room: string) {
  const db = services.db!, list = JSON.stringify([room])
  await emptyRooms(services, request, [room])
  if (services.storage && !await purgeStored(services.storage, [room], await ownFiles(db, list))) throw new Error('Some files of a deleted work remain')
  await db.batch(roomRows(list))
}

/** There is no timer in this service, so what is due is cleared while other requests are served, a few at a time. */
export async function purgeExpired(services: Services, request: Request) {
  const due = await services.db!.all<{ id: string }>('SELECT id FROM artifacts WHERE deleted IS NOT NULL AND NOT ' + kept + ' LIMIT 3')
  for (const { id } of due) await purge(services, request, id).catch(error => console.error('A deleted work was not cleared', (error as Error).message))
}

/** What was deleted in a space: listed, restored, or cleared away at once. */
export async function trash(services: Services, request: Request, user: Identity, id: string | undefined) {
  const db = services.db!, { method } = request
  if (method === 'GET' && !id) {
    const workspace = new URL(request.url).searchParams.get('workspace') ?? ''
    if (!editable((await authorization(db, user, 'workspace', workspace))?.role)) return forbidden()
    services.later?.(purgeExpired(services, request))
    return json({ works: await db.all('SELECT a.id,a.title,a.kind,p.name AS project,u.name AS deletedBy,' +
      'CAST((a.deleted+' + trashDays * day + '-unixepoch()+' + (day - 1) + ')/' + day + ' AS INTEGER) AS days ' +
      'FROM artifacts a JOIN projects p ON p.id=a.project LEFT JOIN people u ON u.id=a.deletedBy ' +
      'WHERE p.workspace=? AND a.' + kept + ' ORDER BY a.deleted DESC,a.rowid DESC', workspace) })
  }
  if (!id || !await allowed(services, user, id)) return forbidden()
  if (method === 'POST') {
    const work = await db.one<{ project: string; deleted: number; deletedBy: string | null }>('SELECT project,deleted,deletedBy FROM artifacts WHERE id=? AND ' + kept, id)
    // Taken back in the list first, so that someone clearing it away at the same moment finds nothing to clear.
    if (!work || !await db.run('UPDATE artifacts SET deleted=NULL,deletedBy=NULL WHERE id=? AND ' + kept, id)) return missing()
    const opened = await tell(services, request, id, 'undelete')
    if (!opened.ok) {
      await db.run('UPDATE artifacts SET deleted=?,deletedBy=? WHERE id=?', work.deleted, work.deletedBy, id)
      return opened
    }
    // Its project may have been deleted meanwhile, and the work moved to another.
    await tell(services, request, id, 'move', { project: work.project })
    return json({ id, projectId: work.project })
  }
  if (method === 'DELETE') {
    // Marked as long overdue first, so that it cannot be restored half cleared, and a failure is picked up later.
    if (!await db.run('UPDATE artifacts SET deleted=1 WHERE id=? AND deleted IS NOT NULL', id)) return missing()
    await purge(services, request, id).catch(error => console.error('A deleted work was not cleared', (error as Error).message))
    return json({ purged: true })
  }
  return missing()
}
