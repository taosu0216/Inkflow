import { describe, expect, it } from 'vitest'
import { parseRange, reserve } from '../src/assets'
import { assetType } from '../src/picture'
import { memoryDatabase } from './memory-db'

const bytes = (...parts: (string | number[])[]) => Uint8Array.from(parts.flatMap(part => typeof part === 'string' ? Array.from(new TextEncoder().encode(part)) : part))
const zeros = [0, 0, 0, 24]

it.each([
  ['png', bytes([0x89], 'PNG\r\n', [0x1a, 0x0a])], ['jpg', bytes([0xff, 0xd8, 0xff, 0xe0])], ['gif', bytes('GIF89a')], ['webp', bytes('RIFF', zeros, 'WEBP')],
  ['mp4', bytes(zeros, 'ftypisom')], ['mp4', bytes(zeros, 'ftypmp42')], ['mov', bytes(zeros, 'ftypqt  ')], ['m4a', bytes(zeros, 'ftypM4A ')],
  ['bin', bytes(zeros, 'ftypheic')], ['bin', bytes(zeros, 'ftypavif')],
  ['webm', bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84], 'webm')], ['bin', bytes([0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x82, 0x88], 'matroska')],
  ['mp3', bytes('ID3', [4, 0, 0])], ['mp3', bytes([0xff, 0xfb, 0x90, 0x00])], ['wav', bytes('RIFF', zeros, 'WAVEfmt ')], ['ogg', bytes('OggS', [0, 2])],
  ['pdf', bytes('%PDF-1.7\n')], ['txt', bytes('姓名,分数\n小林,9\r\n\t完')], ['txt', bytes('<svg onload=alert(1)>')], ['txt', bytes('<!doctype html><script>x</script>')],
  ['txt', bytes('ID3 tags are described here')], ['bin', bytes('PK', [3, 4, 20, 0])], ['bin', bytes('a', [0], 'b')], ['bin', bytes([0xff, 0xfe], 'a', [0])],
  ['bin', bytes([0xc4, 0xe3, 0xba, 0xc3])], ['bin', bytes('log ', [27], '[31m')],
])('reads %s from the contents', (type, input) => { expect(assetType(input)).toBe(type) })

it('reads one range and leaves the rest to a full answer', () => {
  expect(parseRange('bytes=0-1', 100)).toEqual({ offset: 0, length: 2 })
  expect(parseRange('bytes=90-', 100)).toEqual({ offset: 90, length: 10 })
  expect(parseRange('bytes=-10', 100)).toEqual({ offset: 90, length: 10 })
  expect(parseRange('bytes=-500', 100)).toEqual({ offset: 0, length: 100 })
  expect(parseRange('bytes=50-999', 100)).toEqual({ offset: 50, length: 50 })
  expect([parseRange('bytes=100-', 100), parseRange('bytes=-0', 100)]).toEqual(['unsatisfiable', 'unsatisfiable'])
  for (const header of [null, 'bytes=', 'bytes=5-2', 'bytes=0-1,4-5', 'items=0-1']) expect(parseRange(header, 100)).toBeUndefined()
})

it('counts each file once toward a space, however many of its works hold it', async () => {
  const db = memoryDatabase()
  await db.run("INSERT INTO people(id,name,active) VALUES('u','甲','p1')")
  for (const space of ['a', 'b']) {
    await db.run('INSERT INTO workspaces(id,name) VALUES(?,?)', space, space)
    await db.run('INSERT INTO projects(id,name,workspace) VALUES(?,?,?)', 'p' + space, space, space)
  }
  for (const [room, project] of [['one', 'pa'], ['two', 'pa'], ['other', 'pb']]) {
    await db.run("INSERT INTO artifacts(id,project,title,kind,revision,updated) VALUES(?,?,'x','document',1,'')", room, project)
  }
  expect(await reserve(db, 'one', 'first', 60, 100)).toBe('added')
  expect(await reserve(db, 'one', 'first', 60, 100)).toBe('held')
  expect(await reserve(db, 'two', 'first', 60, 100)).toBe('added')
  expect(await reserve(db, 'two', 'second', 41, 100)).toBe('full')
  expect(await reserve(db, 'two', 'second', 40, 100)).toBe('added')
  expect(await reserve(db, 'one', 'third', 1, 100)).toBe('full')
  // Another space has its own total.
  expect(await reserve(db, 'other', 'third', 100, 100)).toBe('added')
})

const origin = process.env.ROOM_TEST_URL
type Sent = { key?: string; cookie?: string; body?: unknown; headers?: Record<string, string> }
function call(path: string, method = 'GET', { key, cookie, body, headers: extra }: Sent = {}) {
  const headers = new Headers(extra)
  if (key) headers.set('Authorization', 'Bearer ' + key)
  if (cookie) headers.set('Cookie', cookie)
  const binary = body instanceof Uint8Array
  if (body && !binary) headers.set('Content-Type', 'application/json')
  return fetch(new URL(path, origin), { method, headers, body: binary ? body as Uint8Array<ArrayBuffer> : body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) })
}
async function person() {
  const response = await call('/api/session', 'POST', { body: {} })
  return response.headers.get('Set-Cookie')!.split(';')[0]
}
const paragraph = { type: 'paragraph', text: '文件' }
async function work(cookie: string, blocks: unknown[] = [paragraph]) {
  const response = await call('/api/compose', 'POST', { cookie, body: { kind: 'document', title: '文件', blocks } })
  expect(response.status).toBe(201)
  const { id } = await response.json() as { id: string }
  return { id, room: '/api/rooms/' + id }
}
const block = (src: string) => ({ type: 'file', src, name: '说明.txt', size: 10 })
const at = (src: string) => '/assets/' + src.slice(6).replace('.', '-')
async function put(room: string, cookie: string, text: string) {
  const response = await call(room + '/assets', 'POST', { cookie, body: bytes(text) })
  expect(response.status).toBe(201)
  return (await response.json() as { src: string }).src
}
const write = (room: string, cookie: string, revision: number, src: string) =>
  call(room + '/composition', 'PATCH', { cookie, body: { revision, changes: [{ op: 'splice', index: 1, deleteCount: 0, blocks: [block(src)] }] } })
const invite = async (room: string, cookie: string, access: string) =>
  await (await call(room + '/invite', 'POST', { cookie, body: { access } })).json() as { key: string; inviteId: string }

describe.skipIf(!origin)('stored files on a running Worker', () => {
  it('takes any file, names its kind from the contents and serves ranges of it', async () => {
    const owner = await person(), { room } = await work(owner)
    const src = await put(room, owner, '0123456789')
    expect(src).toMatch(/^asset:[a-f0-9]{64}\.txt$/)
    // The local server compresses text on the way out. Cloudflare honours no-transform.
    const whole = await call(room + at(src), 'GET', { cookie: owner, headers: { 'Accept-Encoding': 'identity' } })
    expect([whole.status, whole.headers.get('Content-Type'), whole.headers.get('Accept-Ranges'), whole.headers.get('Content-Length')]).toEqual([200, 'text/plain; charset=utf-8', 'bytes', '10'])
    expect([whole.headers.get('X-Content-Type-Options'), whole.headers.get('Content-Disposition'), whole.headers.get('Content-Security-Policy')]).toEqual(['nosniff', 'attachment', "default-src 'none'; sandbox"])
    const part = await call(room + at(src), 'GET', { cookie: owner, headers: { Range: 'bytes=2-5' } })
    expect([part.status, part.headers.get('Content-Range'), part.headers.get('Content-Length'), await part.text()]).toEqual([206, 'bytes 2-5/10', '4', '2345'])
    const tail = await call(room + at(src), 'GET', { cookie: owner, headers: { Range: 'bytes=-3' } })
    expect(await tail.text()).toBe('789')
    const beyond = await call(room + at(src), 'GET', { cookie: owner, headers: { Range: 'bytes=10-' } })
    expect([beyond.status, beyond.headers.get('Content-Range')]).toEqual([416, 'bytes */10'])
    // The address must name the kind the contents have.
    expect((await call(room + at(src).replace(/txt$/, 'pdf'), 'GET', { cookie: owner })).status).toBe(404)
    expect((await call(room + '/assets', 'POST', { cookie: owner, body: new Uint8Array(25 * 1024 * 1024 + 1) })).status).toBe(413)
    expect((await call(room + '/assets', 'POST', { cookie: owner, body: new Uint8Array(25 * 1024 * 1024) })).status).toBe(201)
    // Only uploads may be that large.
    expect((await call(room + '/comments', 'POST', { cookie: owner, body: new Uint8Array(1024 * 1024 + 1) })).status).toBe(413)
  }, 40000)

  it('gives nothing to someone who only knows the address of a file', async () => {
    const owner = await person(), stranger = await person()
    const mine = await work(owner), src = await put(mine.room, owner, 'private ' + crypto.randomUUID())
    const theirs = await work(stranger)
    expect((await call(theirs.room + at(src), 'GET', { cookie: stranger })).status).toBe(404)
    // Writing the address into their own work, or creating a work that names it, changes nothing.
    expect((await write(theirs.room, stranger, 1, src)).ok).toBe(true)
    expect((await call(theirs.room + at(src), 'GET', { cookie: stranger })).status).toBe(404)
    const named = await work(stranger, [block(src)])
    expect((await call(named.room + at(src), 'GET', { cookie: stranger })).status).toBe(404)
    await call(named.room + '/publish', 'POST', { cookie: stranger, body: { revision: 1 } })
    expect((await call('/api/p/' + named.id + at(src))).status).toBe(404)
    expect((await call(mine.room + at(src), 'GET', { cookie: stranger })).status).toBe(403)
    expect((await call(theirs.room + '/assets/adopt', 'POST', { cookie: stranger, body: { from: mine.id } })).ok).toBe(true)
    expect((await call(theirs.room + at(src), 'GET', { cookie: stranger })).status).toBe(404)
  }, 40000)

  it('ends an invitation’s access, including addresses it already made', async () => {
    const owner = await person(), { room, id } = await work(owner)
    const src = await put(room, owner, 'shared ' + crypto.randomUUID())
    const { key, inviteId } = await invite(room, owner, 'read')
    expect((await call(room + at(src), 'GET', { key })).status).toBe(200)
    const { url } = await (await call(room + at(src), 'POST', { key })).json() as { url: string }
    expect(url).toMatch(/\?t=[\w-]{43}$/)
    const played = await call(url, 'GET', { headers: { Range: 'bytes=0-5' } })
    expect([played.status, await played.text()]).toEqual([206, 'shared'])
    // One address opens one file, in one work.
    const other = await put(room, owner, 'other ' + crypto.randomUUID()), ticket = url.split('?')[1]
    expect((await call(room + at(other) + '?' + ticket)).status).toBe(403)
    expect((await call((await work(owner)).room + at(src) + '?' + ticket)).status).toBe(403)
    expect((await call(room + at(src))).status).toBe(403)
    expect((await call(room + at(src), 'POST')).status).toBe(403)
    expect((await call('/api/p/' + id + at(src), 'POST', { key })).status).toBe(404)
    // A member's browser sends its cookie, so its address carries nothing.
    expect((await (await call(room + at(src), 'POST', { cookie: owner })).json() as { url: string }).url).toBe(room + at(src))
    expect((await call(room + '/invite/' + inviteId, 'DELETE', { cookie: owner })).ok).toBe(true)
    expect((await call(url)).status).toBe(403)
    expect((await call(room + at(src), 'GET', { key })).status).toBe(403)
  }, 40000)

  it('shows readers only what the public version uses, and follows each publication', async () => {
    const owner = await person(), { room, id } = await work(owner)
    const src = await put(room, owner, 'public ' + crypto.randomUUID()), reader = '/api/p/' + id + at(src)
    expect((await call(reader)).status).toBe(404)
    await call(room + '/publish', 'POST', { cookie: owner, body: { revision: 1 } })
    expect((await call(reader)).status).toBe(404)
    expect((await write(room, owner, 1, src)).ok).toBe(true)
    expect((await call(reader)).status).toBe(404)
    await call(room + '/publish', 'POST', { cookie: owner, body: { revision: 2 } })
    const seen = await call(reader, 'GET', { headers: { Range: 'bytes=0-5' } })
    expect([seen.status, await seen.text()]).toEqual([206, 'public'])
    await call(room + '/unpublish', 'POST', { cookie: owner, body: { revision: 2 } })
    expect((await call(reader)).status).toBe(404)
  }, 40000)

  it('takes its files into a copy, an import and a copy of the public page', async () => {
    const owner = await person(), { room, id } = await work(owner)
    const src = await put(room, owner, 'copied ' + crypto.randomUUID()), unused = await put(room, owner, 'unused ' + crypto.randomUUID())
    await write(room, owner, 1, src)
    const read = async (path: string, cookie: string) => (await call(path + at(src), 'GET', { cookie })).status
    const cloned = await (await call(room + '/clone', 'POST', { cookie: owner })).json() as { id: string }
    expect(await read('/api/rooms/' + cloned.id, owner)).toBe(200)
    // Only what the copy shows comes along.
    expect((await call('/api/rooms/' + cloned.id + at(unused), 'GET', { cookie: owner })).status).toBe(404)

    // Importing an exported draft creates a work from the same addresses.
    const { draft } = await (await call(room, 'GET', { cookie: owner })).json() as { draft: unknown }
    const imported = await (await call('/api/rooms', 'POST', { cookie: owner, body: draft })).json() as { id: string }
    expect(await read('/api/rooms/' + imported.id, owner)).toBe(200)

    // A reader copies the public page. The source address is what lets the files follow.
    await call(room + '/publish', 'POST', { cookie: owner, body: { revision: 2 } })
    const visitor = await person(), own = await (await call('/api/rooms', 'POST', { cookie: visitor, body: draft })).json() as { id: string }
    expect(await read('/api/rooms/' + own.id, visitor)).toBe(404)
    expect((await call('/api/rooms/' + own.id + '/assets/adopt', 'POST', { cookie: visitor, body: { from: id } })).ok).toBe(true)
    expect(await read('/api/rooms/' + own.id, visitor)).toBe(200)
  }, 60000)
})
