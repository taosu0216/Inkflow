import { describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { ResourceUpdatedNotificationSchema } from '@modelcontextprotocol/sdk/types.js'

const origin = process.env.ROOM_TEST_URL
const project = { title: 'MCP test', kind: 'html', files: { 'index.html': 'before' } }

async function create() {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (process.env.ROOM_CREATE_KEY) headers.set('Authorization', 'Bearer ' + process.env.ROOM_CREATE_KEY)
  const response = await fetch(new URL('/api/rooms', origin), {
    method: 'POST', headers, body: JSON.stringify(project), signal: AbortSignal.timeout(8000),
  })
  expect(response.ok).toBe(true)
  return response.json() as Promise<{ id: string; key: string }>
}

describe.skipIf(!origin)('MCP over a running Worker', () => {
  it('publishes only requested change notifications and closes the stream on workspace token withdrawal', async () => {
    const call = (path: string, method: string, headers: Record<string, string>, body?: unknown) =>
      fetch(new URL(path, origin), {
        method, headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body), signal: AbortSignal.timeout(20000), redirect: 'error',
      })
    const session = await call('/api/session', 'POST', {}, { name: 'integration' })
    const owner = { Cookie: session.headers.get('set-cookie')!.split(';')[0] }
    const { workspaces } = await session.json() as { workspaces: { id: string }[] }
    const tokens = '/api/workspaces/' + workspaces[0].id + '/tokens'
    const key = await call(tokens, 'POST', owner, { name: 'test' })
    const grant = await key.json() as { token: string; id: string }
    const auth = { Authorization: 'Bearer ' + grant.token }
    const created = await call('/mcp', 'POST', auth, {
      jsonrpc: '2.0', method: 'tools/call', id: 1, params: { name: 'create_room', arguments: { draft: project } },
    })
    const { result } = await created.json() as { result: { structuredContent: { id: string } } }
    const room = result.structuredContent.id
    const path = '/api/rooms/' + room
    const access = await call(path + '?access=1', 'GET', auth)
    expect(await access.json()).toMatchObject({ access: 'edit', canInvite: false })
    expect((await call(path + '/invite', 'POST', { ...auth, 'x-inkflow-invite': '1' }, {})).status).toBe(403)
    const version = '2026-07-28', method = 'subscriptions/listen'
    const uri = 'inkflow://rooms/' + room + '/comments'
    const events = await call('/mcp', 'POST', {
      ...auth, Accept: 'application/json, text/event-stream', 'Mcp-Protocol-Version': version, 'Mcp-Method': method,
    }, { jsonrpc: '2.0', id: 2, method, params: {
      notifications: { resourceSubscriptions: [uri] },
      _meta: {
        'io.modelcontextprotocol/protocolVersion': version,
        'io.modelcontextprotocol/clientCapabilities': {},
        'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
      },
    } })
    expect(events.headers.get('Content-Type')).toContain('text/event-stream')
    const reader = events.body!.getReader()
    const decoder = new TextDecoder()
    let pending = ''
    async function receive() {
      for (;;) {
        while (pending.includes('\n\n')) {
          const part = pending.slice(0, pending.indexOf('\n\n'))
          pending = pending.slice(part.length + 2)
          const data = part.split('\n').find(line => line.startsWith('data: '))
          if (data) return JSON.parse(data.slice(6))
        }
        const { value, done } = await reader.read()
        if (done) return
        pending += decoder.decode(value, { stream: true })
      }
    }
    try {
      expect(await receive()).toMatchObject({ method: 'notifications/subscriptions/acknowledged' })
      expect((await call(path + '/publish', 'POST', owner, { revision: 1 })).ok).toBe(true)
      expect((await call(path + '/comments', 'POST', owner, { text: '测试' })).ok).toBe(true)
      expect(await receive()).toMatchObject({
        method: 'notifications/resources/updated', params: { uri, _meta: { 'io.modelcontextprotocol/subscriptionId': 2 } },
      })
      expect((await call(tokens + '/' + grant.id, 'DELETE', owner)).ok).toBe(true)
      expect(await receive()).toMatchObject({ id: 2, result: { resultType: 'complete' } })
      expect(await receive()).toBeUndefined()
      expect((await call(path, 'GET', auth)).status).toBe(403)
    } finally {
      await reader.cancel()
    }
  }, 30000)

  it('uses a real client for tools, resource retrieval, push, and a second connection', async () => {
    const { id, key } = await create()
    const url = new URL('/mcp?room=' + id, origin)
    const auth = { Authorization: 'Bearer ' + key }
    const uri = 'inkflow://rooms/' + id + '/comments'
    const client = new Client({ name: 'test', version: '1.0' })
    const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: auth } })
    let wake: () => void
    const arrived = new Promise<void>(resolve => { wake = resolve })
    client.setNotificationHandler(ResourceUpdatedNotificationSchema, message => {
      if (message.params.uri === uri) wake()
    })
    try {
      await client.connect(transport)
      expect(client.getServerCapabilities()?.resources?.subscribe).toBe(true)
      const tools = await client.listTools()
      expect(tools.tools.some(tool => tool.name === 'write_file')).toBe(true)
      expect((await client.listResources()).resources.some(item => item.uri === uri)).toBe(true)
      const edited = await client.callTool({ name: 'write_file',
        arguments: { revision: 1, path: 'index.html', content: 'after' } })
      expect(edited.isError).not.toBe(true)
      const file = await client.readResource({ uri: 'inkflow://rooms/' + id + '/files/index.html' })
      expect(file.contents[0]).toMatchObject({ text: 'after' })
      const stale = await client.callTool({ name: 'publish', arguments: { revision: 1 } })
      expect(stale.isError).toBe(true)
      const publish = await client.callTool({ name: 'publish', arguments: { revision: 2 } })
      expect(publish.isError).not.toBe(true)
      await client.subscribeResource({ uri })
      const result = await client.callTool({ name: 'add_comment', arguments: { text: '@agent update' } })
      expect(result.isError).not.toBe(true)
      await arrived
      const mentions = await client.callTool({ name: 'list_mentions', arguments: { name: 'agent' } })
      expect(JSON.stringify(mentions.content)).toContain('@agent update')
      const sid = transport.sessionId
      expect(sid).toBeTruthy()
      await client.close()
      const reconnect = new StreamableHTTPClientTransport(url, { sessionId: sid, requestInit: { headers: auth } })
      const second = new Client({ name: 'test', version: '1.0' })
      try {
        const updated = new Promise<void>(resolve => {
          second.setNotificationHandler(ResourceUpdatedNotificationSchema, message => {
            if (message.params.uri === uri) resolve()
          })
        })
        await second.connect(reconnect)
        await reconnect.resumeStream('reconnect')
        await updated
        const comments = await second.readResource({ uri })
        expect(comments.contents[0]).toMatchObject({ text: expect.stringContaining('@agent update') })
        await second.unsubscribeResource({ uri })
        await reconnect.terminateSession()
      } finally {
        await second.close()
      }
    } finally {
      await client.close()
    }
  }, 45000)
})
