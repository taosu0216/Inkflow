import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import * as sync from 'y-protocols/sync'
import * as encoding from 'lib0/encoding'
import type { Project, Snapshot } from '../src/domain'
import { nativeState } from '../src/room/native'

const origin = process.env.ROOM_TEST_URL

async function post<T>(path: string, key: string | undefined, data: unknown): Promise<T> {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (key) headers.set('Authorization', 'Bearer ' + key)
  const response = await fetch(new URL(path, origin), {
    method: 'POST', headers, body: JSON.stringify(data), signal: AbortSignal.timeout(8000),
  })
  expect(response.ok, path + ' returned ' + response.status).toBe(true)
  return response.json() as Promise<T>
}

async function room(project: Project) {
  const { id, key } = await post<{ id: string; key: string }>('/api/rooms', process.env.ROOM_CREATE_KEY, project)
  return { path: '/api/rooms/' + id, reader: '/api/p/' + id, key }
}

function listen(path: string, key?: string) {
  const url = new URL(path, origin)
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:'
  const socket = new WebSocket(url, key ? ['inkflow', 'edit.' + key] : [])
  socket.binaryType = 'arraybuffer'
  const closed = new Promise<number>(resolve => { socket.onclose = event => resolve(event.code) })
  const opened = new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = () => reject(Error('WebSocket failed'))
  })
  function next(event?: string) {
    return new Promise<Record<string, unknown>>(resolve => {
      const receive = (message: MessageEvent) => {
        if (typeof message.data !== 'string') return
        const body = JSON.parse(message.data)
        if (event && body.event !== event) return
        socket.removeEventListener('message', receive)
        resolve(body)
      }
      socket.addEventListener('message', receive)
    })
  }
  return { socket, opened, closed, next }
}

describe.skipIf(!origin)('live changes on a running Worker', () => {
  it('acknowledges durable edits and prevents old offline peers from undoing a restore', async () => {
    const doc = new Y.Doc()
    const entry = JSON.stringify({ version: 1, epoch: 'first', update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64') })
    const { path, key, reader } = await room({ title: 'test', kind: 'document', files: { 'document.json': entry } })
    const url = path + '/collab?epoch=first'
    const a = listen(url, key), b = listen(url, key)
    try {
      await Promise.all([a.opened, b.opened])
      const peerSaved = b.next('saved')
      const flushed = a.next('flushed')
      doc.getText('message').insert(0, 'preserved')
      const buffer = encoding.createEncoder()
      encoding.writeVarUint(buffer, 0)
      sync.writeUpdate(buffer, Y.encodeStateAsUpdate(doc))
      a.socket.send(encoding.toUint8Array(buffer))
      a.socket.send(JSON.stringify({ event: 'flush', token: 9 }))
      expect(await peerSaved).toMatchObject({ revision: 2 })
      expect(await flushed).toMatchObject({ token: 9, revision: 2 })
      await post(path + '/publish', key, { revision: 2 })
      const restored = await post<Snapshot>(path + '/restore', key, { revision: 2, from: 1 })
      expect(await Promise.all([a.closed, b.closed])).toEqual([4001, 4001])
      const stale = listen(url, key)
      await stale.opened
      expect(await stale.closed).toBe(4001)
      expect(nativeState(restored.draft)!.doc.getText('message').toString()).toBe('')
      const published = await (await fetch(new URL(reader, origin))).json() as Project
      expect(nativeState(published)!.doc.getText('message').toString()).toBe('preserved')
    } finally {
      a.socket.close()
      b.socket.close()
    }
  }, 30000)

  it('announces only public collection names and closes open links on revocation', async () => {
    const { path, key, reader } = await room({ title: 'test', kind: 'html', files: {
      'index.html': 'ok', 'inkflow.json': JSON.stringify({ collections: { mine: 'private', votes: 'shared' } }),
    } })
    const grant = await post<{key: string; inviteId: string}>(path + '/invite', key, {})
    await post(path + '/publish', key, { revision: 1 })
    const editor = listen(path + '/live', grant.key)
    const visitor = listen(reader + '/changes')
    try {
      await Promise.all([editor.opened, visitor.opened])
      const changes = visitor.next()
      const viewer = crypto.randomUUID()
      for (const collection of ['mine', 'votes']) {
        await post(reader + '/data', undefined, { viewer, command: { op: 'put', collection, key: 'k', value: 7 } })
      }
      expect(await changes).toEqual({ collection: 'votes' })
      const comments = editor.next('comment')
      await post(path + '/comments', key, { text: '@reader 请检查' })
      expect(await comments).toMatchObject({ comment: { mentions: ['reader'] } })
      const withdrawn = editor.next('publish')
      await post(path + '/unpublish', key, { revision: 1 })
      expect(await withdrawn).toMatchObject({ published: false })
      expect(await visitor.closed).toBe(4004)
      expect((await fetch(new URL(reader, origin))).status).toBe(404)
      const revoke = await fetch(new URL(path + '/invite/' + grant.inviteId, origin), {
        method: 'DELETE', headers: { Authorization: 'Bearer ' + key },
      })
      expect(revoke.ok).toBe(true)
      expect(await editor.closed).toBe(4004)
    } finally {
      editor.socket.close()
      visitor.socket.close()
    }
  }, 30000)
})
