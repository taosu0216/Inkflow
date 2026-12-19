import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import * as sync from 'y-protocols/sync'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { connectRoom } from '../web/native/session'

const connections: Socket[] = []
const cleanups: Array<() => void> = []
class Socket {
  readyState = 0
  packets: Array<string | ArrayBuffer> = []
  url: URL
  protocols: string[]
  constructor(url: URL, protocols: string[]) {
    this.url = url
    this.protocols = protocols
    connections.push(this)
  }
  onopen?: () => void
  onclose?: (event: { code: number }) => void
  onmessage?: (event: { data: string | ArrayBuffer }) => void
  open() { this.readyState = 1; this.onopen?.() }
  send(data: string | ArrayBuffer) { this.packets.push(data) }
  close(code = 1000) { this.readyState = 3; this.onclose?.({ code }) }
  input(data: string | ArrayBuffer) { this.onmessage?.({ data }) }
  begin(server: Y.Doc) {
    this.open()
    const start = encoding.createEncoder()
    encoding.writeVarUint(start, 0)
    sync.writeSyncStep1(start, server)
    this.input(encoding.toUint8Array(start).slice().buffer)
  }
  deliver(server: Y.Doc) {
    const tokens = []
    for (const packet of this.packets.splice(0)) {
      if (typeof packet === 'string') {
        const info = JSON.parse(packet)
        if (info.event === 'flush') tokens.push(info.token)
      } else {
        const decoder = decoding.createDecoder(new Uint8Array(packet))
        if (decoding.readVarUint(decoder) === 0) {
          const reply = encoding.createEncoder()
          encoding.writeVarUint(reply, 0)
          sync.readSyncMessage(decoder, reply, server, 'editor')
          if (encoding.length(reply) > 1) this.input(encoding.toUint8Array(reply).slice().buffer)
        }
      }
    }
    return tokens
  }
}

function editor(epoch = 'original') {
  const doc = new Y.Doc()
  const awareness = new Awareness(doc)
  const onPending = vi.fn(), onSaved = vi.fn(), onReload = vi.fn(), onStatus = vi.fn()
  const { disconnect, discard } = connectRoom({
    doc, awareness, room: { id: 'sample', key: 'private' }, epoch, onPending, onSaved, onReload, onStatus,
  })
  const stop = () => { disconnect(); doc.destroy() }
  cleanups.push(stop)
  return { socket: connections.at(-1)!, doc, awareness, stop, discard, onPending, onSaved, onReload, onStatus }
}

beforeEach(() => {
  vi.useFakeTimers()
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    get length() { return store.size },
    key: (i: number) => [...store.keys()][i],
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('location', new URL('https://example.test/room/sample'))
  vi.stubGlobal('WebSocket', Socket)
})
afterEach(() => {
  cleanups.splice(0).forEach(stop => stop())
  connections.length = 0
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('holds unsent edits until the browser is online and keeps them if a peer restored an older version',()=>{
  const first=editor()
  first.socket.begin(new Y.Doc())
  window.dispatchEvent(new Event('offline'))
  first.doc.getMap('map').set('note','未提交')
  vi.advanceTimersByTime(8000)
  expect(connections).toHaveLength(1)
  window.dispatchEvent(new Event('online'))
  expect(connections).toHaveLength(2)
  connections[1].close(4001)
  expect(first.onPending).toHaveBeenLastCalledWith(true)
  expect(first.onStatus).toHaveBeenLastCalledWith('replaced')
  expect(first.onReload).not.toHaveBeenCalled()
})

it('replays disconnected edits after reopening, merges the remote edit, and waits for this tab’s last write', () => {
  const server = new Y.Doc()
  const first = editor()
  first.doc.getMap('board').set('draft', '离线写入')
  expect(first.onPending).toHaveBeenLastCalledWith(true)
  first.stop()
  server.getMap('board').set('peer', '他人编辑')
  const next = editor()
  const socket = next.socket
  expect(socket.url.toString()).not.toContain('private')
  expect(socket.protocols).toEqual(['inkflow', 'edit.private'])
  socket.begin(server)
  const [token] = socket.deliver(server)
  expect(server.getMap('board').toJSON()).toEqual({ draft: '离线写入', peer: '他人编辑' })
  expect(next.doc.getMap('board').toJSON()).toEqual(server.getMap('board').toJSON())
  next.doc.getMap('board').set('more', '继续修改')
  socket.input(JSON.stringify({ event: 'saved', revision: 4 }))
  socket.input(JSON.stringify({ event: 'flushed', token, revision: 4 }))
  expect(next.onPending).toHaveBeenLastCalledWith(true)
  const [latest] = socket.deliver(server)
  socket.input(JSON.stringify({ event: 'flushed', token: latest, revision: 5 }))
  expect(next.onPending).toHaveBeenLastCalledWith(false)
  expect(next.onSaved).toHaveBeenCalledWith(5)
  expect(localStorage.length).toBe(0)
  server.destroy()
})

it('never writes offline data over a restored version and stops reconnecting a replaced editor', () => {
  const first = editor()
  first.doc.getText().insert(0, '未同步')
  first.stop()
  const next = editor('restored')
  expect(next.doc.getText().toString()).toBe('')
  expect(next.socket.url.searchParams.get('epoch')).toBe('restored')
  next.socket.close(4001)
  expect(next.onReload).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(60_000)
  expect(connections).toHaveLength(2)
})

it('forwards the local pointer only and drops stale peers on disconnect', () => {
  const server = new Y.Doc()
  const remote = new Awareness(server)
  const { socket, awareness } = editor()
  socket.begin(server)
  socket.deliver(server)
  remote.setLocalStateField('pointer', { x: 3, y: 4 })
  const packet = encoding.createEncoder()
  encoding.writeVarUint(packet, 1)
  encoding.writeVarUint8Array(packet, encodeAwarenessUpdate(remote, [remote.clientID]))
  socket.input(encoding.toUint8Array(packet).slice().buffer)
  expect(awareness.getStates().size).toBe(2)
  expect(socket.packets.length).toBe(0)
  awareness.setLocalStateField('pointer', { x: 5, y: 6 })
  const decoder = decoding.createDecoder(new Uint8Array(socket.packets[0] as ArrayBuffer))
  expect(decoding.readVarUint(decoder)).toBe(1)
  applyAwarenessUpdate(remote, decoding.readVarUint8Array(decoder), 'editor')
  expect(remote.getStates().get(awareness.clientID)?.pointer).toEqual({ x: 5, y: 6 })
  socket.close(1006)
  expect(awareness.getStates().size).toBe(1)
  vi.advanceTimersByTime(2000)
  expect(connections).toHaveLength(2)
  server.destroy()
})

it('keeps a newer offline edit when another tab receives an older acknowledgement', () => {
  const first = editor()
  first.doc.getText().insert(0, '第一行')
  const second = editor()
  const server = new Y.Doc()
  second.socket.begin(server)
  const [token] = second.socket.deliver(server)
  first.doc.getText().insert(3, '第二行')
  second.socket.input(JSON.stringify({ event: 'flushed', token, revision: 2 }))
  expect(editor().doc.getText().toString()).toBe('第一行第二行')
  server.destroy()
})

it('keeps a rejected edit for export until the user chooses to open the saved copy', () => {
  const first = editor()
  first.doc.getText().insert(0, '本地内容')
  first.socket.close(4003)
  expect(first.onStatus).toHaveBeenLastCalledWith('limit')
  vi.advanceTimersByTime(60_000)
  expect(connections).toHaveLength(1)
  expect(first.doc.getText().toString()).toBe('本地内容')
  first.discard()
  expect(editor().doc.getText().toString()).toBe('')
})
