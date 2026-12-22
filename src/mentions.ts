import type { Project } from './domain'
import { forbidden, json, missing } from './http'
import { authorization, type Identity } from './identity'
import { describeNative } from './native'
import type { Database } from './platform'
import type { RoomComment } from './room/types'
import type { RequestScope } from './services'
import { blockLine } from './changes'

type Fields = Record<string, any>
type Found = { id?: string; name: string; excerpt: string; author?: string }

/** Every person named in a document, with the block around the name. */
export function mentionsIn(project: Project): Found[] {
  if (project.kind !== 'document') return []
  const found: Found[] = []
  const visit = (value: unknown, block?: Fields) => {
    if (Array.isArray(value)) return value.forEach(item => visit(item, block))
    if (!value || typeof value !== 'object') return
    const item = value as Fields
    if (item.mention) found.push({ id: item.mention.id, name: item.mention.name, excerpt: block ? blockLine(block) : '' })
    else Object.values(item).forEach(child => visit(child, typeof item.type === 'string' && item.text !== undefined ? item : block))
  }
  visit((describeNative(project) as { blocks?: unknown }).blocks)
  return found
}

/** Tell members who were named since the last time. Only a higher count opens a notice, so rewording is quiet. */
export async function noteMentions(db: D1Database, room: string, draft: Project, comments: RoomComment[], latest: () => string) {
  const written = mentionsIn(draft), said = comments.flatMap(({ mentions, text, author }): Found[] => mentions.map(name => ({ name, excerpt: text.replace(/\s+/g, ' ').slice(0, 200), author })))
  const { results: before } = await db.prepare('SELECT person,times,excerpt FROM mentions WHERE room=?').bind(room).all<{ person: string; times: number; excerpt: string }>()
  if (!written.length && !said.length && !before.length) return
  const { results: members } = await db.prepare('SELECT p.id,p.name FROM people p JOIN members m ON m.person=p.id JOIN projects j ON j.workspace=m.workspace JOIN artifacts a ON a.project=j.id WHERE a.id=?')
    .bind(room).all<{ id: string; name: string }>()
  const steps = members.flatMap(member => {
    const named = written.filter(item => item.id ? item.id === member.id : item.name === member.name)
    const told = said.filter(item => item.name === member.name && item.author !== member.name)
    const past = before.find(row => row.person === member.id), old = past?.times ?? 0, mine = [...named, ...told]
    // The newest is the last comment, unless that one was already reported.
    const last = told.length && told[told.length - 1].excerpt !== past?.excerpt ? told[told.length - 1] : named[named.length - 1] ?? told[told.length - 1]
    if (mine.length === old) return []
    if (mine.length < old) return [db.prepare('UPDATE mentions SET times=? WHERE room=? AND person=?').bind(mine.length, room, member.id)]
    const author = last.author ?? latest()
    // Someone who writes their own name needs no notice.
    return [db.prepare('INSERT INTO mentions(room,person,times,excerpt,author,created,seen) VALUES(?,?,?,?,?,unixepoch(),IIF(?,unixepoch(),NULL)) ON CONFLICT(room,person) DO UPDATE SET ' +
      'times=excluded.times,excerpt=excluded.excerpt,author=excluded.author,created=excluded.created,seen=excluded.seen')
      .bind(room, member.id, mine.length, last.excerpt, author, author === member.name ? 1 : 0)]
  })
  if (steps.length) await db.batch(steps)
}

/** Who can be named in this work. Someone holding only a link sees no member list. */
export async function people(scope: RequestScope) {
  const { user, services: { db }, id } = scope
  const state = await scope.meta()
  if (!state?.canRead) return forbidden()
  if (!db || !user || !await authorization(db, user, 'room', id)) return json({ people: [] })
  return json({ people: await db.all('SELECT p.id,p.name FROM people p JOIN members m ON m.person=p.id JOIN projects j ON j.workspace=m.workspace JOIN artifacts a ON a.project=j.id WHERE a.id=? ORDER BY m.rowid LIMIT 500', id) })
}

/** The notices of one person. Leaving a workspace hides its notices. */
export async function notices(db: Database, user: Identity, method: string, room?: string) {
  if (user.scope) return forbidden()
  if (method === 'GET' && !room) return json({ mentions: await db.all(
    'SELECT n.room,a.title,a.kind,n.excerpt,n.author,n.created,n.seen IS NOT NULL AS seen FROM mentions n JOIN artifacts a ON a.id=n.room JOIN projects p ON p.id=a.project ' +
    'JOIN members m ON m.workspace=p.workspace AND m.person=n.person WHERE n.person=? AND n.times>0 AND n.created>unixepoch()-2592000 ORDER BY n.seen IS NOT NULL,n.created DESC LIMIT 30', user.id) })
  if (method === 'POST' && room) {
    await db.run('UPDATE mentions SET seen=unixepoch() WHERE room=? AND person=? AND seen IS NULL', room, user.id)
    return json({ ok: true })
  }
  return missing()
}
