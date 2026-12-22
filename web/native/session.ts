import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as sync from 'y-protocols/sync'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import { fromBase64, toBase64 } from 'lib0/buffer'
import { agentSeats } from './agents'
import { documentFormat } from '../../src/native'

export type Connection = 'connecting' | 'online' | 'offline' | 'uncached' | 'replaced' | 'limit' | 'revoked' | 'deleted' | 'outdated' | 'error'
export type RoomEvents = {
  onSaved?: (revision: number) => void
  onPending?: (pending: boolean) => void
  onReload?: () => void
}

type RoomOptions = RoomEvents & {
  doc: Y.Doc
  awareness: Awareness
  room: { id: string; key: string }
  epoch: string
  onStatus: (status: Connection) => void
}

// A tab owns its own unsent edits. Reopening a tab may replay several outboxes;
// only clear the copies which were acknowledged and haven't changed in the meantime.
function outbox(prefix: string, doc: Y.Doc) {
  const key = prefix + doc.clientID
  const copies = new Map<string, string>()
  let queued: Uint8Array | undefined
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i)
      if (!name?.startsWith(prefix)) continue
      const data = localStorage.getItem(name)
      if (data) {
        Y.applyUpdate(doc, fromBase64(data), 'replay')
        copies.set(name, data)
      }
    }
  } catch {
    // Browsers can deny storage. The in-memory document still reconnects normally.
  }
  return {
    restored: copies.size > 0,
    push(update: Uint8Array) {
      queued = queued ? Y.mergeUpdates([queued, update]) : update
      const data = toBase64(queued)
      try {
        localStorage.setItem(key, data)
        copies.set(key, data)
        return true
      } catch {
        return false
      }
    },
    clear() {
      queued = undefined
      try {
        for (const [name, value] of copies) {
          if (localStorage.getItem(name) === value) localStorage.removeItem(name)
        }
        copies.clear()
      } catch {
        // A repeated Yjs update on the next load is idempotent.
      }
    },
  }
}

function packet(type: 0 | 1, write: (encoder: encoding.Encoder) => void) {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, type)
  write(encoder)
  return encoding.toUint8Array(encoder).slice().buffer
}

/** The document holds blocks this page does not know. Reload once; a page that is still old then shows a notice. */
function reloadPage() {
  try {
    if (Date.now() - Number(sessionStorage.getItem('inkflow.reloaded')) < 60_000) return
    sessionStorage.setItem('inkflow.reloaded', String(Date.now()))
    location.reload()
  } catch { /* Without storage a loop cannot be prevented, so the person reloads. */ }
}

/** Synchronizes a Yjs document and per-editor presence until disconnect is called. */
export function connectRoom(options: RoomOptions) {
  const { doc, awareness, room, epoch, onPending, onSaved, onStatus, onReload } = options
  const url = new URL('/api/rooms/' + encodeURIComponent(room.id) + '/collab', location.origin)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('epoch', epoch)
  url.searchParams.set('format', String(documentFormat))

  const cache = outbox('inkflow.pending:' + room.id + ':' + epoch + ':', doc)
  let pending = cache.restored
  let token = pending ? 1 : 0
  let connected = false
  let uncached = false
  let stopped = false
  let offline = false
  let deleted = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let delay = 750
  let socket: WebSocket
  const remote = Symbol('server')
  const agents = agentSeats(doc, awareness, remote)
  onPending?.(pending)

  function sendCursor() {
    if (socket.readyState !== 1 || stopped) return
    const update = encodeAwarenessUpdate(awareness, [awareness.clientID])
    socket.send(packet(1, e => encoding.writeVarUint8Array(e, update)))
  }

  function cursor(_: unknown, origin: unknown) {
    if (origin === 'local') sendCursor()
  }

  function flush() {
    if (pending) socket.send(JSON.stringify({ event: 'flush', token }))
  }

  function edit(update: Uint8Array, origin: unknown) {
    if (origin === remote) return
    // A deleted work takes nothing. What is typed is kept on this device for when it is restored.
    if (deleted && cache.push(update)) return
    token++
    if (!pending) onPending?.(true)
    pending = true
    uncached = !cache.push(update)
    if (uncached) onStatus('uncached')
    if (!connected || stopped || socket.readyState !== 1) return
    socket.send(packet(0, e => sync.writeUpdate(e, update)))
    flush()
  }

  function receive(data: ArrayBuffer | string) {
    if (typeof data === 'string') {
      const message = JSON.parse(data)
      if (message.event === 'flushed' && pending && token === message.token) {
        pending = false
        cache.clear()
        onPending?.(false)
        if (uncached) onStatus('online')
        uncached = false
      }
      if (message.event === 'agent') agents.visit(message)
      if (message.event === 'flushed' || message.event === 'saved') onSaved?.(message.revision)
      return
    }
    const decoder = decoding.createDecoder(new Uint8Array(data))
    const kind = decoding.readVarUint(decoder)
    if (kind === 1) {
      applyAwarenessUpdate(awareness, decoding.readVarUint8Array(decoder), remote)
      return
    }
    if (kind !== 0) return
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, 0)
    const step = sync.readSyncMessage(decoder, encoder, doc, remote, error => { throw error })
    if (encoding.length(encoder) > 1) socket.send(encoding.toUint8Array(encoder).slice().buffer)
    if (step === sync.messageYjsSyncStep1) {
      // All offline edits were just sent in step 2. Later edits use incremental updates.
      connected = true
      delay = 750
      onStatus(uncached ? 'uncached' : 'online')
      flush()
    }
  }

  function connect() {
    if (stopped || offline) return
    clearTimeout(retry)
    socket = new WebSocket(url, room.key ? ['inkflow', 'edit.' + room.key] : ['inkflow'])
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      if (stopped || offline) return
      socket.send(packet(0, e => sync.writeSyncStep1(e, doc)))
      sendCursor()
    }
    socket.onmessage = ({ data }) => {
      if (stopped || offline) return
      try {
        receive(data)
      } catch {
        socket.close(4002)
        stopped = true
        onStatus('error')
      }
    }
    socket.onclose = ({ code }) => {
      if (stopped) return
      connected = false
      const peers = [...awareness.getStates().keys()].filter(id => id !== awareness.clientID)
      removeAwarenessStates(awareness, peers, remote)
      if (code === 4006) {
        deleted = stopped = true
        // Words kept on this device do not hold the person here.
        if (pending && !uncached) onPending?.(pending = false)
        onStatus('deleted')
        return
      }
      if (code >= 4001 && code <= 4005) {
        stopped = true
        if (code === 4001 && !pending) onReload?.()
        if (code === 4005 && !pending) reloadPage()
        onStatus(code === 4001 ? 'replaced' : code === 4003 ? 'limit' : code === 4004 ? 'revoked' : code === 4005 ? 'outdated' : 'error')
        return
      }
      onStatus(uncached ? 'uncached' : 'offline')
      if (offline) return
      retry = setTimeout(connect, delay)
      delay = Math.min(15000, delay * 2)
    }
  }

  const pause = () => {
    if(stopped) return
    offline = true
    connected = false
    clearTimeout(retry)
    if(socket.readyState < 2) socket.close()
  }
  const online = () => {
    offline = false
    if (socket.readyState === 3) connect()
  }
  doc.on('update', edit)
  awareness.on('update', cursor)
  window.addEventListener('online', online)
  window.addEventListener('offline', pause)
  connect()
  function disconnect() {
    stopped = true
    clearTimeout(retry)
    doc.off('update', edit)
    awareness.off('update', cursor)
    agents.leave()
    window.removeEventListener('online', online)
    window.removeEventListener('offline', pause)
    socket.close()
  }
  return {
    disconnect,
    discard() {
      disconnect()
      cache.clear()
      onPending?.(false)
    },
  }
}
