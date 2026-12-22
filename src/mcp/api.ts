import { sourcePathIssue, type Snapshot } from '../domain'
import type { RoomSummary } from '../platform'

export type Call = (request: Request) => Promise<Response>
export type Params = Record<string, unknown>

export class Failure extends Error {
  constructor(readonly code: number, message: string, readonly status = 200) {
    super(message)
  }
}

export function invalid(message = '请检查请求参数。'): never {
  throw new Failure(-32602, message)
}

export function identifier(value: unknown) {
  if (typeof value !== 'string' || !/^[\w-]{1,128}$/.test(value)) invalid('作品或项目编号无效。')
  return value
}

export function filePath(value: unknown) {
  if (typeof value !== 'string' || sourcePathIssue(value)) invalid('文件路径无效，或包含不应公开的文件。')
  return value
}

export function stale(revision?: number): never {
  throw new Failure(-32009, '有人先保存了新版本' + (revision ? '，现在是第 ' + revision + ' 版' : '') + '。请重新读取，把改动合到最新内容上，再用新的版本号提交。', 409)
}

function failed(status: number, detail: { message?: string; revision?: number }): never {
  if (status === 409) stale(detail.revision)
  if (status === 401 || status === 403) throw new Failure(-32001, '当前授权不能执行这项操作。请核对作品编号，或请所有者给编辑权限。', status)
  if (status === 404) throw new Failure(-32002, '找不到作品、版本或会话。可以用 list_rooms 查作品编号。', status)
  if (status === 413) throw new Failure(-32602, detail.message ?? '内容或订阅数量超出限制。', status)
  if (status === 400) invalid(detail.message)
  if (status === 422) throw new Failure(-32602, '作品含有此接口无法保留的内容，请在编辑器里修改。', status)
  throw new Failure(-32603, '服务暂时不可用。', 503)
}

export class Api {
  readonly origin: string
  readonly bound?: string
  readonly session: string | null
  private readonly headers = new Headers()

  constructor(request: Request, private readonly call: Call) {
    const url = new URL(request.url)
    this.origin = url.origin
    if (url.searchParams.has('room')) this.bound = identifier(url.searchParams.get('room'))
    this.session = request.headers.get('Mcp-Session-Id')
    for (const name of ['Authorization', 'Cookie', 'Mcp-Session-Id']) {
      const value = request.headers.get(name)
      if (value) this.headers.set(name, value)
    }
  }

  room(id?: unknown) {
    if (this.bound && id !== undefined && id !== this.bound) invalid('此连接仅限选定的作品。')
    return identifier(this.bound ?? id)
  }

  /** For answers where the refusal itself is what the caller needs to read. */
  request(path: string, method = 'GET', body?: unknown, websocket = false) {
    const headers = new Headers(this.headers)
    const raw = body instanceof Uint8Array
    if (body !== undefined) headers.set('Content-Type', raw ? 'application/octet-stream' : 'application/json')
    if (websocket) {
      headers.set('Upgrade', 'websocket')
      headers.set('Sec-WebSocket-Protocol', 'inkflow')
    }
    return this.call(new Request(this.origin + path, {
      method, headers, body: raw ? body as Uint8Array<ArrayBuffer> : JSON.stringify(body), redirect: 'manual',
    }))
  }

  async send(path: string, method = 'GET', body?: unknown, websocket = false) {
    const response = await this.request(path, method, body, websocket)
    if (!response.ok && !(websocket && response.webSocket)) {
      failed(response.status, await response.json().catch(() => ({})) as { message?: string; revision?: number })
    }
    return response
  }

  async read<T>(path: string, method = 'GET', body?: unknown) {
    const response = await this.send(path, method, body)
    return response.json() as Promise<T>
  }

  async rooms(): Promise<Pick<RoomSummary, 'id' | 'title' | 'kind' | 'revision'>[]> {
    if (!this.bound) return (await this.read<{ rooms: RoomSummary[] }>('/api/rooms')).rooms
    const { draft, revision } = await this.snapshot(this.bound)
    return [{ id: this.bound, title: draft.title, kind: draft.kind, revision }]
  }

  private current?: Promise<Snapshot>
  snapshot(room: string) {
    const path = '/api/rooms/' + this.room(room)
    if (this.bound) return this.current ??= this.read<Snapshot>(path)
    return this.read<Snapshot>(path)
  }

  get subscriptionPath() {
    return '/api/rooms/' + this.room() + '/mcp'
  }
}
