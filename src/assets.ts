import { parseProject, type Project } from './domain'
import { forbidden, invalid, json, missing, payload, unavailable } from './http'
import type { Identity } from './identity'
import { nativeAssets } from './native'
import { assetType, type AssetType } from './picture'
import type { Database } from './platform'
import type { RequestScope, Services } from './services'

export const assetLimits = { bytes: 25 * 1024 * 1024, files: 300, total: 100 * 1024 * 1024, space: 1024 * 1024 * 1024 }
/** Nothing here is a type a browser runs. Text of any kind, markup included, is plain text. */
const types: Record<AssetType, string> = {
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8', bin: 'application/octet-stream',
}
const stored = new RegExp('^([a-f0-9]{64})-(' + Object.keys(types).join('|') + ')$')

export type Kept = { hash: string; bytes: number }
type Found = { name: string; bytes: number }

/** The room holds the list of files of a work, so every question about them goes there. */
function ask(services: Services, req: Request, headers: Headers, id: string, body: object, published = false) {
  const trusted = new Headers(headers)
  trusted.set('x-inkflow-internal', '1')
  trusted.set('Content-Type', 'application/json')
  trusted.delete('Upgrade')
  return services.rooms.dispatch(id, 'asset', new Request(new URL('/api/' + (published ? 'p' : 'rooms') + '/' + id + '/asset', req.url),
    { method: 'POST', headers: trusted, body: JSON.stringify(body) }))
}

/** Count a file toward its space. One statement checks and writes, so two uploads cannot both take the last room. */
export async function reserve(db: Database, room: string, hash: string, bytes: number, limit: number) {
  // The same contents held by two works of a space are stored once, and counted once.
  const added = await db.run(`INSERT OR IGNORE INTO work_files(room,hash,bytes) SELECT ?,?,? WHERE ? + (SELECT COALESCE(SUM(size),0) FROM
    (SELECT MAX(f.bytes) AS size FROM work_files f JOIN artifacts a ON a.id=f.room JOIN projects p ON p.id=a.project
    WHERE p.workspace=(SELECT w.workspace FROM artifacts b JOIN projects w ON w.id=b.project WHERE b.id=?) AND f.hash<>? GROUP BY f.hash)) <= ?`,
    room, hash, bytes, bytes, room, hash, limit)
  if (added) return 'added'
  return await db.one('SELECT 1 AS held FROM work_files WHERE room=? AND hash=?', room, hash) ? 'held' : 'full'
}

/** List files under a work, within the limit of the work and of its space. */
async function keep(services: Services, req: Request, headers: Headers, id: string, files: Kept[]) {
  const added: string[] = [], { db } = services
  const undo = async () => { for (const hash of added) await db!.run('DELETE FROM work_files WHERE room=? AND hash=?', id, hash) }
  for (const file of db ? files : []) {
    const result = await reserve(db!, id, file.hash, file.bytes, assetLimits.space)
    if (result === 'full') {
      await undo()
      return json({ error: 'limit_exceeded', message: '这个空间里的文件合计最多 1 GiB，现在放不下了。' }, 413)
    }
    if (result === 'added') added.push(file.hash)
  }
  const kept = await ask(services, req, headers, id, { op: 'keep', files })
  if (!kept.ok) await undo()
  return kept
}

/** Which of these names the work holds and this caller may read. */
async function find(services: Services, req: Request, headers: Headers, id: string, names: string[], published: boolean, ticket?: string) {
  const response = await ask(services, req, headers, id, { op: 'find', names, ticket }, published)
  return response.ok ? (await response.json() as { files: Found[] }).files : response
}

const hashes = (files: Found[]) => files.map(({ name, bytes }) => ({ hash: name.slice(0, 64), bytes }))

/** The files a draft names. A draft from a newer editor cannot be read here; it is kept as it is, with nothing listed. */
export function filesOf(project: Project) {
  try { return [...nativeAssets(project)] } catch { return [] }
}

/** A person may bring a file from any work of their own spaces. An invitation, or knowing an address, gives nothing here. */
export async function adoptOwn(services: Services, req: Request, user: Identity, to: string, names: string[]) {
  const wanted = names.map(name => name.slice(0, 64))
  if (!services.db || user.preview || !wanted.length) return
  const files = await services.db.all<Kept>(`SELECT DISTINCT f.hash, f.bytes FROM work_files f JOIN artifacts a ON a.id=f.room
    JOIN projects p ON p.id=a.project JOIN members m ON m.workspace=p.workspace
    WHERE m.person=? AND (? IS NULL OR m.workspace=?) AND f.hash IN (SELECT value FROM json_each(?))`,
    user.id, user.scope, user.scope, JSON.stringify(wanted))
  // The caller just created `to`, so it is theirs to edit.
  if (files.length) await keep(services, req, new Headers({ 'x-inkflow-access': 'edit' }), to, files)
}

/** A copy of a public work has its blocks but not their files. Readers can see those files, so the copy may list them. */
async function adopt(scope: RequestScope) {
  const { req, services, headers, id } = scope
  if (!(await scope.meta())?.canEdit) return forbidden()
  const { from } = await payload(req)
  if (typeof from !== 'string' || !/^[\w-]{1,64}$/.test(from)) return invalid()
  const response = await services.rooms.dispatch(id, 'read', new Request(new URL('/api/rooms/' + id, req.url), { headers }))
  const draft = response.ok ? parseProject((await response.json() as { draft: Project }).draft) : null
  const wanted = draft ? filesOf(draft) : []
  if (wanted.length) {
    // Asked as a reader, so only what the source has published can come across.
    const found = await find(services, req, new Headers(), from, wanted, true)
    if (Array.isArray(found) && found.length) {
      const kept = await keep(services, req, headers, id, hashes(found))
      if (!kept.ok) return kept
    }
  }
  return json({ adopted: true })
}

/** One range of bytes. Anything else is answered with the whole file, as HTTP allows. */
export function parseRange(header: string | null, size: number) {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '') ?? []
  if (!first && !last) return
  const start = first ? Number(first) : Math.max(0, size - Number(last))
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1
  if (start >= size || !first && !Number(last)) return 'unsatisfiable'
  return start <= end ? { offset: start, length: end - start + 1 } : undefined
}

async function upload(scope: RequestScope, bytes: Uint8Array) {
  const { req, services, headers, id } = scope
  if (!(await scope.meta())?.canEdit) return forbidden()
  if (!bytes.byteLength) return invalid('这个文件是空的。')
  const type = assetType(bytes)
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), byte => byte.toString(16).padStart(2, '0')).join('')
  // Listed before it is stored, so a work over its limit cannot leave files behind.
  const kept = await keep(services, req, headers, id, [{ hash, bytes: bytes.byteLength }])
  if (!kept.ok) return kept
  await services.storage!.put('assets/' + hash + '.' + type, bytes)
  return json({ src: 'asset:' + hash + '.' + type, bytes: bytes.byteLength }, 201)
}

async function send(scope: RequestScope, hash: string, type: AssetType) {
  const { req, services, headers, id, reader } = scope, name = hash + '.' + type
  const found = await find(services, req, headers, id, [name], reader, new URL(req.url).searchParams.get('t') ?? undefined)
  if (!Array.isArray(found)) return found
  if (!found[0]) return missing()
  const size = found[0].bytes, range = parseRange(req.headers.get('Range'), size)
  if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  const body = await services.storage!.open('assets/' + name, range)
  if (!body) return missing()
  return new Response(body, { status: range ? 206 : 200, headers: {
    'Content-Type': types[type], 'Content-Length': String(range ? range.length : size), 'Accept-Ranges': 'bytes',
    ...range && { 'Content-Range': 'bytes ' + range.offset + '-' + (range.offset + range.length - 1) + '/' + size },
    // no-transform: a compressed text file would no longer match the ranges asked of it.
    'Cache-Control': 'private, max-age=60, no-transform', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
    ...(type === 'txt' || type === 'bin') && { 'Content-Disposition': 'attachment' },
  } })
}

/** A player or a download link cannot send an invitation key, so its holder gets an address for one file. */
async function address(scope: RequestScope, child: string, name: string) {
  const { req, services, headers, id } = scope
  const response = await ask(services, req, headers, id, { op: 'ticket', names: [name] })
  if (!response.ok) return response
  const { ticket } = await response.json() as { ticket: string }
  return json({ url: '/api/rooms/' + id + '/assets/' + child + (ticket ? '?t=' + ticket : '') })
}

/** Files are stored by their contents. Knowing an address gives nothing: the work must list it, and the caller must reach the work. */
export async function assets(scope: RequestScope, child: string | undefined, bytes: Uint8Array): Promise<Response> {
  const { req, services, reader } = scope
  if (!services.storage) return unavailable()
  if (req.method === 'POST' && !reader) {
    if (!child) return upload(scope, bytes)
    if (child === 'adopt') return adopt(scope)
  }
  const [, hash, type] = stored.exec(child ?? '') ?? []
  if (!hash) return missing()
  if (req.method === 'GET') return send(scope, hash, type as AssetType)
  return req.method === 'POST' && !reader ? address(scope, child!, hash + '.' + type) : missing()
}
