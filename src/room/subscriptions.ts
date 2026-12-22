import { digest, invalid, json, missing, randomCode, tooLarge } from '../http'
import type { Grant, Head } from './storage'
import type { RoomSockets } from './sockets'

type Session = { hash: string; issued?: string }
type Input = Record<string, unknown>

// The legacy MCP transport splits its event stream and its subscription changes across requests.
export async function sessionKey(request: Request, body: Input): Promise<Session | null> {
  const issued = request.method === 'POST' && body.action === 'start' ? randomCode() : undefined
  const id = issued || request.headers.get('Mcp-Session-Id')
  if (!id || !/^[\w-]{43}$/.test(id)) return null
  return { hash: await digest(id), issued }
}

export class Subscriptions {
  constructor(private readonly sql: SqlStorage, private readonly sockets: RoomSockets) {
    sql.exec(`CREATE TABLE IF NOT EXISTS subscriptions (
      session TEXT PRIMARY KEY, principal TEXT NOT NULL, topics TEXT NOT NULL, expires INTEGER NOT NULL
    )`)
  }

  handle(request: Request, body: Input, grant: Grant, head: Head, key: Session | null) {
    const { method, headers } = request
    const identity = { ...head, access: grant.access }
    if (!key) {
      if (headers.has('Mcp-Session-Id')) return missing()
      if (method === 'GET' && !headers.has('Upgrade')) return json(identity)
      return invalid()
    }
    const principal = JSON.stringify([grant.inviteId, headers.get('x-inkflow-user')])
    if (key.issued) {
      this.sql.exec('DELETE FROM subscriptions WHERE expires <= unixepoch()')
      this.sql.exec("INSERT INTO subscriptions VALUES (?, ?, '[]', unixepoch() + 86400)", key.hash, principal)
      return json({ session: key.issued })
    }
    const row = this.sql.exec<{ topics: string }>(`SELECT topics FROM subscriptions
      WHERE session = ? AND principal = ? AND expires > unixepoch()`, key.hash, principal).toArray().at(0)
    if (!row) return missing()
    const topics: string[] = JSON.parse(row.topics)
    if (method === 'GET') {
      if (!headers.has('Upgrade')) return json(identity)
      return this.sockets.connect(request,
        { channel: 'live', inviteId: grant.inviteId, name: decodeURIComponent(headers.get('x-inkflow-agent') ?? '') || 'AI 助手', session: key.hash }, undefined, topics)
    }
    if (method === 'DELETE') {
      this.sql.exec('DELETE FROM subscriptions WHERE session = ?', key.hash)
      this.sockets.subscriptions(key.hash, null)
      return json({})
    }
    const { action, topic } = body
    if (method !== 'POST' || typeof topic !== 'string' || topic.length > 160 ||
        (action !== 'subscribe' && action !== 'unsubscribe')) return invalid()
    const next = action === 'subscribe' ? [...new Set([...topics, topic])] : topics.filter(t => t !== topic)
    if (next.length > 64) return tooLarge()
    this.sql.exec('UPDATE subscriptions SET topics = ? WHERE session = ?', JSON.stringify(next), key.hash)
    this.sockets.subscriptions(key.hash, next)
    return json({})
  }
}
