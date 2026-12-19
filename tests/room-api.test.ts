import { describe, expect, it } from 'vitest'
import type { Project, Snapshot } from '../src/domain'
import type { HistoryEntry, RoomComment } from '../src/room/types'

const origin = process.env.ROOM_TEST_URL
const draft = (title: string): Project => ({
  title, kind: 'html', files: {
    'index.html': title,
    'inkflow.json': JSON.stringify({ collections: { shared: 'shared', notes: 'private' } }),
  },
})

async function request(path: string, method: string, key?: string, body?: unknown) {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (key) headers.set('Authorization', 'Bearer ' + key)
  return fetch(new URL(path, origin), {
    method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(8000),
  })
}

async function create() {
  const created = await request('/api/rooms', 'POST', process.env.ROOM_CREATE_KEY, draft('first'))
  expect(created.ok).toBe(true)
  const { id, key } = await created.json() as {id: string, key: string}
  return { room: '/api/rooms/' + id, reader: '/api/p/' + id, key }
}

describe.skipIf(!origin)('room history, sharing and storage on a running Worker', () => {
  it('restores as a new revision without publishing it or losing stored records', async () => {
    const { room, reader, key } = await create()
    await request(room, 'PUT', key, { revision: 1, draft: draft('second') })
    await request(room + '/publish', 'POST', key, { revision: 2 })
    const viewer = crypto.randomUUID()
    const put = { viewer, command: { op: 'put', collection: 'shared', key: 'a', value: 7, ifVersion: 0 } }
    expect((await request(reader + '/data', 'POST', undefined, put)).ok).toBe(true)
    expect((await request(room + '/restore', 'POST', key, { revision: 1, from: 1 })).status).toBe(409)
    const restored = await request(room + '/restore', 'POST', key, { revision: 2, from: 1 })
    expect(await restored.json() as Snapshot).toEqual({ revision: 3, draft: draft('first'), published: draft('second') })
    const history = await (await request(room + '/history', 'GET', key)).json() as HistoryEntry[]
    expect(history.map(h => [h.revision, h.published, h.restoredFrom])).toEqual([
      [3, false, 1], [2, true, null], [1, false, null],
    ])
    expect(await (await request(room + '/history/2', 'GET', key)).json()).toEqual(draft('second'))
    expect(await (await request(reader, 'GET')).json()).toEqual(draft('second'))
    expect((await request(reader + '/data', 'POST', undefined, put)).status).toBe(409)
  }, 30000)

  it('isolates draft records, public records and each reader’s private records', async () => {
    const { room, reader, key } = await create()
    const viewer = crypto.randomUUID()
    const write = { viewer, command: { op: 'put', collection: 'notes', key: 'selection', value: 'private' } }
    const list = { viewer, command: { op: 'list', collection: 'notes' } }
    expect((await request(room + '/data', 'POST', undefined, write)).ok).toBe(false)
    expect((await request(room + '/data', 'POST', key, write)).ok).toBe(true)
    expect((await request(reader + '/data', 'POST', undefined, list)).status).toBe(404)
    await request(room + '/publish', 'POST', key, { revision: 1 })
    expect(await (await request(reader + '/data', 'POST', undefined, list)).json()).toEqual([])
    await request(reader + '/data', 'POST', undefined, write)
    const others = await request(reader + '/data', 'POST', undefined, { ...list, viewer: crypto.randomUUID() })
    expect(await others.json()).toEqual([])
    const mine = await request(reader + '/data', 'POST', undefined, list)
    expect(await mine.json()).toMatchObject([{ value: 'private', mine: true }])
  }, 30000)

  it('supports limited invitations, mentions and replies, then revokes the grant', async () => {
    const { room, key } = await create()
    const issued = await request(room + '/invite', 'POST', key, { access: 'comment' })
    const grant = await issued.json() as { key: string, inviteId: string }
    expect(grant.key).toBeTruthy()
    expect(await (await request(room + '?access=1', 'GET', key)).json()).toMatchObject({ access: 'edit', canInvite: true })
    expect(await (await request(room + '?access=1', 'GET', grant.key)).json()).toMatchObject({ access: 'comment', canInvite: false })
    expect((await request(room, 'PUT', grant.key, { revision: 1, draft: draft('forbidden') })).ok).toBe(false)
    expect((await request(room + '/invite', 'POST', grant.key, {})).ok).toBe(false)
    const comments = room + '/comments'
    const post = await request(comments, 'POST', grant.key, { text: '@设计 @设计 @editor-1 请看', anchor: '标题' })
    const thread = await post.json() as RoomComment
    expect(thread.mentions).toEqual(['设计', 'editor-1'])
    const reply = await request(comments, 'POST', key, { text: '已改', parentId: thread.id })
    expect(await reply.json()).toMatchObject({ parentId: thread.id, text: '已改' })
    await request(comments + '/' + thread.id, 'PATCH', key, { resolved: true })
    const messages = await (await request(comments, 'GET', key)).json() as RoomComment[]
    expect(messages.map(m => m.resolved)).toEqual([true, false])
    expect((await request(room + '/invite/' + grant.inviteId, 'DELETE', key)).ok).toBe(true)
    expect((await request(comments, 'GET', grant.key)).ok).toBe(false)
    expect((await request(room, 'GET', key)).ok).toBe(true)
  }, 30000)
})
