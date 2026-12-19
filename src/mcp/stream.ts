import { object } from '../http'
import { Api, Failure, invalid, type Params } from './api'
import { describeChanges, resource, uri } from './resources'

type Listener = { room: string; topics: Set<string>; socket: WebSocket }
type Id = string | number

export async function stream(api: Api, id?: Id, params?: Params) {
  const modern = id !== undefined
  const targets = new Map<string, Set<string>>()
  if (modern) {
    const filter = params?.notifications
    if (!object(filter)) invalid()
    const addresses = filter.resourceSubscriptions ?? []
    if (!Array.isArray(addresses) || addresses.length > 64) invalid()
    for (const address of addresses) {
      const { room, topic } = resource(api, address)
      if (!targets.has(room)) targets.set(room, new Set())
      targets.get(room)!.add(topic)
    }
    if (targets.size > 6) invalid('每条通知连接最多订阅六件作品。')
  } else {
    targets.set(api.room(), new Set())
  }

  const listeners: Listener[] = []
  let closed = false
  let heartbeat: ReturnType<typeof setInterval> | undefined
  function cleanup() {
    closed = true
    clearInterval(heartbeat)
    for (const listener of listeners) listener.socket.close(1000)
  }

  try {
    for (const [room, topics] of targets) {
      const path = modern ? '/api/rooms/' + room + '/live' : api.subscriptionPath
      const { webSocket } = await api.send(path, 'GET', undefined, true)
      if (!webSocket) throw new Failure(-32603, '通知连接失败。', 503)
      listeners.push({ room, topics, socket: webSocket })
    }
  } catch (error) {
    cleanup()
    throw error
  }

  const encoder = new TextEncoder()
  const _meta = modern ? { 'io.modelcontextprotocol/subscriptionId': id } : undefined
  const streamId = crypto.randomUUID()
  let event = 0
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      function send(message: unknown) {
        if (closed) return
        // Reconnection invalidates every watched URI, including edits missed while disconnected.
        const prefix = modern ? '' : 'id: ' + streamId + '-' + (++event) + '\n'
        controller.enqueue(encoder.encode(prefix + 'event: message\ndata: ' + JSON.stringify(message) + '\n\n'))
      }
      function finish() {
        if (closed) return
        if (modern) send({ jsonrpc: '2.0', id, result: { resultType: 'complete', _meta } })
        cleanup()
        controller.close()
      }
      const notify = (method: string, params: Params) => send({
        jsonrpc: '2.0', method, params: { ...params, _meta },
      })
      if (modern) {
        const subscribed = listeners.flatMap(({ room, topics }) => Array.from(topics, topic => uri(room, topic)))
        notify('notifications/subscriptions/acknowledged', { notifications: { resourceSubscriptions: subscribed } })
      } else {
        controller.enqueue(encoder.encode(': connected\n\n'))
      }
      heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(': keep-alive\n\n'))
      }, 15000)
      for (const listener of listeners) {
        const { room, socket } = listener
        socket.addEventListener('message', event => {
          if (closed || typeof event.data !== 'string') return
          const data = JSON.parse(event.data)
          if (!modern && data.event === 'subscriptions') {
            listener.topics = new Set(data.topics)
            if (!data.initial) return
          }
          for (const topic of listener.topics) {
            if (data.initial || describeChanges(topic, data.event)) {
              notify('notifications/resources/updated', { uri: uri(room, topic) })
            }
          }
        })
        socket.addEventListener('close', finish)
        socket.addEventListener('error', finish)
        socket.accept()
        if (modern) socket.send(JSON.stringify({ type: 'identity', name: 'AI 助手' }))
      }
    },
    cancel: cleanup,
  })
  return new Response(body, { headers: {
    'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no',
  } })
}
