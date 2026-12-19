import { describe, expect, it } from 'vitest'

const origin = process.env.ROOM_TEST_URL
const createKey = process.env.ROOM_CREATE_KEY
const project = (text: string) => ({
  title: 'Test room', kind: 'html', files: { 'index.html': '<h1>' + text + '</h1>' },
})

function request(path: string, method = 'GET', key?: string, body?: unknown) {
  const headers = new Headers()
  if (key) headers.set('Authorization', 'Bearer ' + key)
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  return fetch(new URL(path, origin), {
    method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(8000), redirect: 'error',
  })
}

async function create() {
  const response = await request('/api/rooms', 'POST', createKey, project('first'))
  expect(response.ok, 'create returned ' + response.status).toBe(true)
  const { id, key, revision } = await response.json() as { id: string; key: string; revision: number }
  expect(revision).toBe(1)
  expect(Boolean(id && key)).toBe(true)
  return { path: '/api/rooms/' + id, reader: '/api/p/' + id, key }
}

type Presence = { peers: number; revision: number; published: boolean }

function connect({ path, key }: Awaited<ReturnType<typeof create>>) {
  const url = new URL(path + '/live', origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url, ['inkflow', 'edit.' + key])
  // A broadcast can precede the HTTP response that caused it.
  const queue: Presence[] = []
  let wake: (() => void) | undefined
  socket.onmessage = event => {
    queue.push(JSON.parse(event.data))
    wake?.()
  }
  socket.onclose = socket.onerror = () => wake?.()
  async function receive(expected: Partial<Presence>) {
    const deadline = Date.now() + 5000
    while (true) {
      while (queue.length) {
        const message = queue.shift()!
        if (Object.entries(expected).every(([k, value]) => message[k as keyof Presence] === value)) return
      }
      if (socket.readyState >= WebSocket.CLOSING) throw Error('Room connection ended before notification')
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Missing room notification ' + JSON.stringify(expected))), deadline - Date.now())
        wake = () => { clearTimeout(timer); resolve() }
      })
    }
  }
  return { receive, close: () => socket.close() }
}

describe.skipIf(!origin)('Worker HTTP and WebSocket contracts', () => {
  it('keeps editor rights scoped to a room and only serves an explicitly published version', async () => {
    const { path, reader, key } = await create()
    const other = await create()
    expect((await request(reader)).status).toBe(404)
    for (const unauthorized of [undefined, other.key]) {
      const read = await request(path, 'GET', unauthorized)
      const write = await request(path, 'PUT', unauthorized, { revision: 1, draft: project('other') })
      const release = await request(path + '/publish', 'POST', unauthorized, { revision: 1 })
      for (const denied of [read, write, release]) expect([401, 403, 404]).toContain(denied.status)
    }
    expect(await (await request(path, 'GET', key)).json()).toEqual({
      revision: 1, draft: project('first'), published: null,
    })
    const publish = (revision: number) => request(path + '/publish', 'POST', key, { revision })
    expect(await (await publish(1)).json()).toMatchObject({ revision: 1 })
    const edit = await request(path, 'PUT', key, { revision: 1, draft: project('second') })
    expect(await edit.json()).toMatchObject({ revision: 2 })
    expect((await publish(1)).status).toBe(409)
    expect(await (await request(reader)).json()).toEqual(project('first'))
    expect(await (await publish(2)).json()).toMatchObject({ revision: 2 })
    expect(await (await request(reader)).json()).toEqual(project('second'))
    expect((await request(other.reader)).status).toBe(404)
  }, 30000)

  it('accepts exactly one of two concurrent writes to the same revision', async () => {
    const { path, key } = await create()
    const drafts = [project('left'), project('right')]
    const responses = await Promise.all(drafts.map(draft => request(path, 'PUT', key, { revision: 1, draft })))
    expect(responses.map(response => response.status).sort()).toEqual([200, 409])
    const winner = responses.findIndex(response => response.ok)
    expect(await (await request(path, 'GET', key)).json()).toEqual({
      revision: 2, draft: drafts[winner], published: null,
    })
  }, 15000)

  it('announces peer counts, saves and publication and restores the revision on reconnect', async () => {
    const room = await create()
    const first = connect(room)
    let second: ReturnType<typeof connect> | undefined
    try {
      await first.receive({ peers: 1, revision: 1, published: false })
      second = connect(room)
      await Promise.all([first.receive({ peers: 2 }), second.receive({ peers: 2 })])
      const write = await request(room.path, 'PUT', room.key, { revision: 1, draft: project('new') })
      expect(write.ok).toBe(true)
      await Promise.all([first.receive({ revision: 2 }), second.receive({ revision: 2 })])
      const publication = await request(room.path + '/publish', 'POST', room.key, { revision: 2 })
      expect(publication.ok).toBe(true)
      await second.receive({ revision: 2, published: true })
      second.close()
      await first.receive({ peers: 1, revision: 2 })
      second = connect(room)
      await second.receive({ peers: 2, revision: 2, published: true })
    } finally {
      first.close()
      second?.close()
    }
  }, 30000)
})
