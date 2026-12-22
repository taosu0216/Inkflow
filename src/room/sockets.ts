import { parseProject, type Project } from '../domain'
import { cursorMessage, initialSync, nativeState, readCursor, syncUpdate, type Cursor } from './native'
import { documentFormat, formatNeeded } from '../native'
import type { RoomStore } from './storage'
import type { LiveEvent, RoomComment } from './types'

type Channel = 'live' | 'collab' | 'preview' | 'published'
type Peer = {
  channel: Channel; inviteId?: string; userId?: string; name?: string; cursor?: Cursor; session?: string; expires?:number
  /** The newest kind of block an editor's page knows, and the code that closes it when a document holds a newer one. */
  format?: number; outdated?: number
}

function peer(socket: WebSocket): Peer {
  return socket.deserializeAttachment()
}

function active(socket: WebSocket) {
  if(socket.readyState!==WebSocket.OPEN) return false
  const {expires}=peer(socket)
  if(expires&&expires*1000<=Date.now()) {
    socket.close(4004,'Access expired')
    return false
  }
  return true
}

function send(socket: WebSocket, payload: string | Uint8Array) {
  if (socket.readyState !== WebSocket.OPEN) return
  try {
    socket.send(payload)
  } catch {
    socket.close(1011, 'Delivery failed')
  }
}

function reject(socket: WebSocket, tooLarge = false) {
  send(socket, JSON.stringify({ event: 'error', code: tooLarge ? 'limit_exceeded' : 'invalid_command' }))
  socket.close(tooLarge ? 4003 : 4002)
}

export class RoomSockets {
  constructor(private readonly ctx: DurableObjectState, private readonly store: RoomStore) {}

  private connections(channel?: Channel, except?: WebSocket) {
    return this.ctx.getWebSockets(channel).filter(s => s !== except && active(s))
  }

  connect(request: Request, info: Peer, project?: Project, topics?: string[]) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response(null, { status: 426 })
    const state = project && nativeState(project)
    if (info.channel === 'collab' && !state) return new Response(null, { status: 400 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server, [info.channel])
    server.serializeAttachment({ ...info, userId: request.headers.get('x-inkflow-user') || undefined,
      expires:Number(request.headers.get('x-inkflow-expires'))||undefined })
    if (topics) send(server, JSON.stringify({ event: 'subscriptions', initial: true, topics }))
    if (info.channel === 'live') this.notify('presence')
    if (state) {
      if ((new URL(request.url).searchParams.get('epoch') ?? '') !== state.epoch) {
        server.close(4001, 'Reload document')
      } else if ((info.format ?? 1) < documentFormat && formatNeeded(state.doc) > (info.format ?? 1)) {
        // Nothing has been sent yet, so the page has nothing it could delete.
        server.close(info.outdated, 'Reload page')
      } else {
        send(server, initialSync(state.doc))
        for (const other of this.connections('collab', server)) {
          const cursor = peer(other).cursor
          if (cursor) send(server, cursorMessage(cursor))
        }
      }
    }
    const headers = new Headers()
    const protocols = request.headers.get('Sec-WebSocket-Protocol')?.split(/,\s*/)
    if (protocols?.includes('inkflow')) headers.set('Sec-WebSocket-Protocol', 'inkflow')
    return new Response(null, { status: 101, webSocket: client, headers })
  }

  private broadcast(channel: Channel, payload: string | Uint8Array, except?: WebSocket) {
    for (const socket of this.connections(channel, except)) send(socket, payload)
  }

  /** Close editors that would delete what was just added, before they hear of it. */
  private turnAway(revision: number) {
    const behind = this.connections('collab').filter(socket => (peer(socket).format ?? 1) < documentFormat)
    if (!behind.length) return
    const needed = formatNeeded(nativeState(this.store.project(revision)!)!.doc)
    for (const socket of behind) if ((peer(socket).format ?? 1) < needed) socket.close(peer(socket).outdated, 'Reload page')
  }

  nativeSaved(packet: Uint8Array, revision: number, except?: WebSocket, agent?: string) {
    this.turnAway(revision)
    this.broadcast('collab', packet, except)
    // Editors place the agent where the update above just landed, so the order matters.
    if (agent) this.visit(agent, 'edit')
    this.broadcast('collab', JSON.stringify({ event: 'saved', revision }))
    this.live({ event: 'save', incremental: true, by: agent })
  }

  /** An agent sends requests and keeps no socket open. Tell the people editing that it is here. */
  visit(name: string, doing: 'read' | 'edit' | 'comment') {
    this.broadcast('collab', JSON.stringify({ event: 'agent', name, doing }))
  }

  notify(event: LiveEvent['event'], comment?: RoomComment, except?: WebSocket, by?: string) {
    this.live({ event, comment, by }, except)
  }

  private live(change: Pick<LiveEvent, 'event' | 'comment' | 'incremental' | 'by'>, except?: WebSocket) {
    const sockets = this.connections('live', except)
    if (!sockets.length) return
    const { revision, publishedRevision } = this.store.head()!
    const names = sockets.map(s => peer(s).name || '协作者')
    const message: LiveEvent = {
      ...change, peers: names.length, names, revision, published: publishedRevision !== null, publishedRevision,
    }
    const json = JSON.stringify(message)
    for (const socket of sockets) send(socket, json)
  }

  records(channel: 'preview' | 'published', collection: string) {
    this.broadcast(channel, JSON.stringify({ collection }))
  }

  subscriptions(session: string, topics: string[] | null) {
    for (const socket of this.connections('live')) {
      if (peer(socket).session !== session) continue
      if (!topics) socket.close(4004, 'Session closed')
      else send(socket, JSON.stringify({ event: 'subscriptions', topics }))
    }
  }

  revoke(inviteId: string) {
    for (const socket of this.connections()) {
      if (peer(socket).inviteId === inviteId) socket.close(4004, 'Access revoked')
    }
  }

  /** `except` names the one sign-in that stays connected. */
  disconnect(userId: string, except?: string) {
    for (const socket of this.connections()) {
      const subject=peer(socket).userId
      if (subject!==except && (subject===userId || subject?.startsWith(userId+':'))) socket.close(4004, 'Access revoked')
    }
  }

  discard() {
    for (const socket of this.connections()) socket.close(4006, 'Work deleted')
  }

  /** A page that comes back to a deleted work is told, and does not keep trying. */
  refuse(request: Request) {
    const { 0: client, 1: server } = new WebSocketPair()
    server.accept()
    server.close(4006, 'Work deleted')
    const headers = new Headers()
    if (request.headers.get('Sec-WebSocket-Protocol')?.split(/,\s*/).includes('inkflow')) headers.set('Sec-WebSocket-Protocol', 'inkflow')
    return new Response(null, { status: 101, webSocket: client, headers })
  }

  closeAll() {
    for (const socket of this.connections()) socket.close(4004, 'Work removed')
  }

  withdraw() {
    for (const socket of this.connections('published')) socket.close(4004, 'Publication withdrawn')
  }

  reload() {
    for (const socket of this.connections('collab')) socket.close(4001, 'Reload document')
  }

  close(socket: WebSocket) {
    const info = peer(socket)
    if (info?.channel === 'live') this.notify('presence', undefined, socket)
    if (info?.cursor) {
      this.broadcast('collab', cursorMessage({ ...info.cursor, json: 'null' }), socket)
    }
  }

  message(socket: WebSocket, message: string | ArrayBuffer) {
    if (!active(socket)) return
    if (socket.readyState !== WebSocket.OPEN) return
    const info = peer(socket)
    try {
      if (typeof message === 'string') {
        if (message.length > 1024) return reject(socket, true)
        const data = JSON.parse(message)
        if (info.channel === 'live' && data?.type === 'identity' && typeof data.name === 'string') {
          socket.serializeAttachment({ ...info, name: data.name.trim().slice(0, 60) })
          this.notify('presence')
        } else if (info.channel === 'collab' && data?.event === 'flush' && Number.isSafeInteger(data.token)) {
          send(socket, JSON.stringify({ event: 'flushed', token: data.token, revision: this.store.head()!.revision }))
        }
        return
      }
      if (info.channel !== 'collab') return reject(socket)
      const bytes = new Uint8Array(message)
      if (bytes[0] === 1) {
        if (bytes.length > 1200) return reject(socket, true)
        const cursor = readCursor(bytes)
        if (info.cursor && (info.cursor.id !== cursor.id || info.cursor.clock > cursor.clock)) return
        if (!info.cursor && this.connections('collab', socket).some(s => peer(s).cursor?.id === cursor.id)) return
        socket.serializeAttachment({ ...info, cursor })
        this.broadcast('collab', cursorMessage(cursor), socket)
        return
      }
      if (bytes.length > 768 * 1024) return reject(socket, true)
      const revision = this.store.head()!.revision
      const update = syncUpdate(this.store.project(revision)!, bytes)
      if (update.reply) send(socket, update.reply)
      if (update.draft && update.broadcast) {
        if (!parseProject(update.draft)) return reject(socket, true)
        this.store.append(revision + 1, update.draft, info.name || '协作者',null,update.delta)
        this.nativeSaved(update.broadcast, revision + 1, socket)
        return true
      }
    } catch {
      reject(socket)
    }
  }
}
