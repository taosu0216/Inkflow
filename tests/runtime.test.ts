import { describe, expect, it } from 'vitest'

const origin = process.env.ROOM_TEST_URL
type Row = { id: string; key: string; value: unknown; version: number; mine: boolean }
type Scope = 'private' | 'public' | 'shared'

function drawing(collections: Record<string, Scope>) {
  return {
    title: 'Sketchbook', kind: 'html',
    files: {
      'index.html': '<canvas width="320" height="200"></canvas>',
      'inkflow.json': JSON.stringify({ collections }),
    },
  }
}

function send(path: string, body: unknown, token?: string, method = 'POST') {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (token) headers.set('Authorization', 'Bearer ' + token)
  return fetch(new URL(path, origin), {
    method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(8000),
  })
}

async function board(published = true) {
  const project = drawing({ palette: 'private', signatures: 'public', shapes: 'shared' })
  const created = await send('/api/rooms', project, process.env.ROOM_CREATE_KEY)
  expect(created.ok, 'create returned ' + created.status).toBe(true)
  const { id, key } = await created.json() as { id: string; key: string }
  const editor = '/api/rooms/' + id
  const reader = '/api/p/' + id
  const publish = async (revision: number) => {
    const result = await send(editor + '/publish', { revision }, key)
    expect(result.status).toBe(200)
  }
  const data = (viewer: string, command: unknown) => send(reader + '/data', { viewer, command })
  async function rows(viewer: string, command: unknown) {
    const response = await data(viewer, command)
    expect(response.status).toBe(200)
    return await response.json() as Row[]
  }
  if (published) await publish(1)
  return {
    reader, publish, data, rows,
    edit: (draft: typeof project) => send(editor, { revision: 1, draft }, key, 'PUT'),
  }
}

const list = (collection: string) => ({ op: 'list', collection })
const put = (collection: string, value: unknown, ifVersion = 0) =>
  ({ op: 'put', collection, key: 'circle', value, ifVersion })
const remove = (collection: string, ifVersion: number) =>
  ({ op: 'remove', collection, key: 'circle', ifVersion })

describe.skipIf(!origin)('Published project runtime', () => {
  it('keeps private preferences separate and scopes edits to each public contributor', async () => {
    const { rows, data } = await board()
    const a = crypto.randomUUID(), b = crypto.randomUUID()
    await rows(a, put('palette', { color: 'red' }))
    expect(await rows(b, list('palette'))).toEqual([])
    await rows(b, put('palette', { color: 'blue' }))
    expect(await rows(a, list('palette'))).toMatchObject([{ mine: true, value: { color: 'red' } }])

    const [first] = await rows(a, put('signatures', 'sunset'))
    expect(first).toEqual({
      id: expect.any(String), key: 'circle', mine: true, value: 'sunset', version: expect.any(Number),
    })
    const seenByB = { ...first, mine: false }
    expect(await rows(b, list('signatures'))).toEqual([seenByB])
    expect((await data(b, remove('signatures', first.version))).status).toBe(409)
    const both = await rows(b, put('signatures', 'dawn'))
    expect(JSON.stringify(both)).not.toContain(a)
    expect(JSON.stringify(both)).not.toContain(b)
    expect(both).toContainEqual(seenByB)
    const own = both.find(row => row.mine)!
    expect(own).toMatchObject({ key: 'circle', value: 'dawn' })
    expect(await rows(b, remove('signatures', own.version))).toEqual([seenByB])
    expect(await rows(a, list('signatures'))).toEqual([first])
  }, 30000)

  it('accepts a single concurrent move and rejects stale deletion after a shape is recreated', async () => {
    const { rows, data } = await board()
    const a = crypto.randomUUID(), b = crypto.randomUUID()
    const [shape] = await rows(a, put('shapes', { x: 0 }))
    const moves = await Promise.all([a, b].map((viewer, i) =>
      data(viewer, put('shapes', { x: i + 1 }, shape.version))))
    expect(moves.map(response => response.status).sort()).toEqual([200, 409])
    const winner = moves.findIndex(response => response.ok)
    const [moved] = await rows(a, list('shapes'))
    expect(moved).toMatchObject({ id: shape.id, value: { x: winner + 1 }, mine: winner === 0 })
    expect(await rows(b, remove('shapes', moved.version))).toEqual([])
    const [replacement] = await rows(b, put('shapes', { x: 3 }))
    expect((await data(a, remove('shapes', moved.version))).status).toBe(409)
    expect(await rows(b, list('shapes'))).toEqual([replacement])
    expect(await (await board()).rows(b, list('shapes'))).toEqual([])
  }, 30000)

  it('uses published grants, including revocations, without exposing formerly private records', async () => {
    const { rows, data, edit, reader, publish } = await board(false)
    const a = crypto.randomUUID(), b = crypto.randomUUID()
    expect((await data(a, list('shapes'))).status).toBe(404)
    await publish(1)
    await rows(a, put('palette', { color: 'red' }))
    expect((await send(reader + '/invoke', { name: 'drawing.lookup', input: {} })).status).toBe(403)
    const editResult = await edit(drawing({ palette: 'public', layers: 'shared' }))
    expect(await editResult.json()).toMatchObject({ revision: 2 })
    expect((await data(a, list('layers'))).status).toBe(403)
    await rows(a, put('shapes', { x: 4 }))
    await publish(2)
    expect((await data(a, list('shapes'))).status).toBe(403)
    expect((await data(a, put('shapes', { x: 9 }))).status).toBe(403)
    expect(await rows(b, list('palette'))).toEqual([])
    expect(await rows(a, list('layers'))).toEqual([])
  }, 30000)

  it('notifies readers of a shared change by collection name alone', async () => {
    const { reader, rows } = await board()
    const url = new URL(reader + '/changes', origin)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url)
    try {
      await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve()
        socket.onerror = () => reject(Error('Could not open the published change stream'))
      })
      // WebSocket frame order makes the shared change a barrier for the private write.
      const first = new Promise<string>(resolve => {
        socket.onmessage = event => resolve(event.data)
      })
      const viewer = crypto.randomUUID()
      await rows(viewer, put('palette', { color: 'violet' }))
      await rows(viewer, put('shapes', { x: 8, y: 10 }))
      expect(JSON.parse(await first)).toEqual({ collection: 'shapes' })
    } finally {
      socket.close()
    }
  }, 20000)
})
