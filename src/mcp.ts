import { json, object, readBytes } from './http'
import { Api, Failure, invalid, type Call, type Params } from './mcp/api'
import { listResources, readResource, resource } from './mcp/resources'
import { stream } from './mcp/stream'
import { instructions, legacyVersions, modernVersion, serverInfo } from './mcp/guide'
import { callTool, tools } from './mcp/tools'

const versions = [modernVersion, ...legacyVersions]
const versionKey = 'io.modelcontextprotocol/protocolVersion'
type Id = string | number | null

function error(id: Id, code: number, message: string, status: number, data?: unknown) {
  return json({ jsonrpc: '2.0', id, error: { code, message, data } }, status)
}

function headerName(headers: Headers) {
  const value = headers.get('Mcp-Name')
  if (!value?.startsWith('=?base64?') || !value.endsWith('?=')) return value
  try {
    const binary = atob(value.slice(9, -2))
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, c => c.charCodeAt(0)))
  } catch {
    return null
  }
}

function checkHeaders(headers: Headers, method: string, params: Params, id: Id) {
  const version = headers.get('MCP-Protocol-Version')
  const meta = object(params._meta) ? params._meta : {}
  const declared = meta[versionKey]
  if (version && !versions.includes(version)) {
    return error(id, -32022, '不支持此协议版本。', 400, { supported: versions, requested: version })
  }
  if (version === modernVersion || declared !== undefined) {
    const name = method === 'tools/call' ? params.name : method === 'resources/read' ? params.uri : undefined
    if (!version || declared !== version || headers.get('Mcp-Method') !== method ||
        (name !== undefined && headerName(headers) !== name)) {
      return error(id, -32020, '请求头和请求内容不匹配。', 400)
    }
    if (!object(meta['io.modelcontextprotocol/clientInfo']) || !object(meta['io.modelcontextprotocol/clientCapabilities'])) {
      return error(id, -32602, '请提供客户端信息和能力声明。', 400)
    }
  }
}

/** A 401 with this header lets MCP clients open the browser sign-in by themselves. */
function signIn(request: Request) {
  const response = error(null, -32001, '请先登录。支持登录的客户端会打开浏览器，也可以填写空间凭证。', 401)
  response.headers.set('WWW-Authenticate', `Bearer resource_metadata="${new URL(request.url).origin}/.well-known/oauth-protected-resource"`)
  return response
}

async function rpc(api: Api, method: string, params: Params, modern: boolean) {
  const capabilities = { tools: {}, resources: { subscribe: modern || !!api.bound } }
  switch (method) {
    case 'server/discover':
      return { supportedVersions: versions, capabilities, instructions, _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } }
    case 'initialize': {
      const version = params.protocolVersion
      const protocolVersion = typeof version === 'string' && legacyVersions.includes(version) ? version : legacyVersions[0]
      return { protocolVersion, serverInfo, capabilities, instructions }
    }
    case 'ping': return {}
    case 'tools/list': return { tools: tools(api) }
    case 'tools/call': return callTool(api, params)
    case 'resources/templates/list':
      return { resourceTemplates: [{ uriTemplate: 'inkflow://rooms/{room}/files/{+path}', name: '源文件', mimeType: 'text/plain' }] }
    case 'resources/list': return listResources(api)
    case 'resources/read': return readResource(api, params.uri)
    case 'resources/subscribe':
    case 'resources/unsubscribe': {
      if (!api.bound || !api.session || modern) invalid('请通过作品地址建立订阅会话。')
      const { topic } = resource(api, params.uri)
      const action = method === 'resources/subscribe' ? 'subscribe' : 'unsubscribe'
      return api.read<Params>(api.subscriptionPath, 'POST', { action, topic })
    }
    default: throw new Failure(-32601, '找不到此方法。', modern ? 404 : 200)
  }
}

/** Streamable HTTP. The injected caller routes every operation through the normal application permissions. */
export async function handleMcp(request: Request, call: Call): Promise<Response> {
  const { method, headers } = request
  const origin = headers.get('Origin')
  if (origin !== null && origin !== new URL(request.url).origin) return error(null, -32001, '请求来源无效。', 403)
  if (!/^Bearer [\w-]+$/i.test(headers.get('Authorization') || '') &&
      !/(?:^|;\s*)(?:ink_session|inkflow_session|__Host-inkflow_session)=[^;]/.test(headers.get('Cookie') || '')) {
    return signIn(request)
  }
  let id: Id = null
  try {
    const api = new Api(request, call)
    const modern = headers.get('MCP-Protocol-Version') === modernVersion
    if (method !== 'POST') {
      if (!modern && api.bound && api.session) {
        if (method === 'GET') return await stream(api)
        if (method === 'DELETE') {
          await api.read(api.subscriptionPath, 'DELETE')
          return new Response(null, { status: 204 })
        }
      }
      return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    }
    if (headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return error(null, -32600, '请发送 JSON。', 415)
    }
    const bytes = await readBytes(request.body, 1024 * 1024)
    if (!bytes) return error(null, -32600, '请求内容过大。', 413)
    let input: unknown
    try {
      input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
      return error(null, -32700, '无法读取请求内容。', 400)
    }
    if (!object(input) || input.jsonrpc !== '2.0' || typeof input.method !== 'string' ||
        (input.params !== undefined && !object(input.params)) ||
        (input.id !== undefined && typeof input.id !== 'string' && !Number.isSafeInteger(input.id))) {
      return error(null, -32600, '请求格式无效。', 400)
    }
    id = (input.id as Id | undefined) ?? null
    const params = (input.params || {}) as Params
    const mismatch = checkHeaders(headers, input.method, params, id)
    if (mismatch) return mismatch
    let session: string | undefined
    if (api.bound && input.method === 'initialize' && id !== null) {
      const started = await api.read<{session: string}>(api.subscriptionPath, 'POST', { action: 'start' })
      session = started.session
    } else {
      await api.read(api.bound ? api.subscriptionPath : '/api/session')
    }
    if (id === null) return new Response(null, { status: 202 })
    if (modern && input.method === 'subscriptions/listen') return await stream(api, id, params)
    const result = await rpc(api, input.method, params, modern)
    return json({
      jsonrpc: '2.0', id, result: modern ? { ...result, resultType: 'complete' } : result,
    }, 200, session ? { 'Mcp-Session-Id': session } : undefined)
  } catch (exception) {
    if (exception instanceof Failure) {
      // A revoked or expired space token needs a new sign-in. A valid one that lacks access does not.
      if (exception.status === 403 && /^Bearer ink_/i.test(headers.get('Authorization') || '')) {
        const session = await call(new Request(new URL('/api/session', request.url), { headers: { Authorization: headers.get('Authorization')! } }))
        if (session.status === 403) return signIn(request)
      }
      return error(id, exception.code, exception.message, exception.status)
    }
    return error(id, -32603, '服务暂时不可用。', 500)
  }
}
