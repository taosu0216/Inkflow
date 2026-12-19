import { describe, expect, it, vi } from 'vitest'
import { handleMcp } from '../src/mcp'

const url = 'https://example.test/mcp?room=abc'
const current = '2026-07-28'
const secret = 'test-only-secret'
const headers = {
  'Content-Type': 'application/json', Authorization: 'Bearer ' + secret, Accept: 'application/json, text/event-stream',
}
const metadata = {
  'io.modelcontextprotocol/protocolVersion': current,
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0' },
  'io.modelcontextprotocol/clientCapabilities': {},
}

function post(method: string, params: object, extra: Record<string, string> = {}) {
  return new Request(url, { method: 'POST', headers: { ...headers, ...extra },
    body: JSON.stringify({ jsonrpc: '2.0', id: 17, method, params }) })
}

const api = async () => Response.json({ id: 'abc', title: 'Document', access: 'edit' })

describe('MCP transport', () => {
  it('rejects cross-site access, mismatched routing headers and missing credentials before calling the API', async () => {
    const call = vi.fn(api)
    const cross = post('initialize', {}, { Origin: 'https://untrusted.example' })
    expect((await handleMcp(cross, call)).status).toBe(403)
    const invalid = post('tools/call', { _meta: metadata, name: 'publish' }, {
      'MCP-Protocol-Version': current, 'Mcp-Method': 'tools/call', 'Mcp-Name': 'list_rooms',
    })
    expect(await (await handleMcp(invalid, call)).json()).toMatchObject({ error: { code: -32020 } })
    expect((await handleMcp(new Request(url), call)).status).toBe(401)
    expect(call).not.toHaveBeenCalled()
  })

  it('supports per-request discovery and refuses unrelated room addresses', async () => {
    const discovery = post('server/discover', { _meta: metadata }, {
      'MCP-Protocol-Version': current, 'Mcp-Method': 'server/discover',
    })
    expect(await (await handleMcp(discovery, api)).json()).toMatchObject({
      id: 17, result: { resultType: 'complete', supportedVersions: expect.arrayContaining([current]) },
    })
    const call = vi.fn(async (request: Request) => {
      expect(new URL(request.url).pathname).toBe('/api/rooms/abc/mcp')
      return api()
    })
    for (const uri of ['https://untrusted.example/', 'inkflow://rooms/other/draft', 'inkflow://rooms/abc/files/../a']) {
      const response = await handleMcp(post('resources/read', { uri }), call)
      expect(await response.json()).toMatchObject({ id: 17, error: expect.any(Object) })
    }
  })

  it('uses the caller’s revision for file writes and reports a stale write without overwriting other files', async () => {
    const draft = { title: 'test', kind: 'html', files: { 'index.html': 'v1', 'style.css': 'color' } }
    let saved: unknown
    const call = async (request: Request) => {
      expect(request.headers.get('Authorization')).toBe('Bearer ' + secret)
      if (new URL(request.url).pathname.endsWith('/mcp')) return api()
      if (request.method === 'GET') return Response.json({ revision: 2, draft, published: null })
      saved = await request.json()
      return Response.json({ revision: 3 })
    }
    const write = (revision: number) => post('tools/call', {
      name: 'write_file', arguments: { path: 'index.html', content: 'v2', revision },
    })
    const stale = await handleMcp(write(1), call)
    expect(await stale.json()).toMatchObject({ result: { isError: true } })
    expect(saved).toBeUndefined()
    const success = await handleMcp(write(2), call)
    expect(await success.text()).not.toContain(secret)
    expect(saved).toEqual({ revision: 2, draft: { ...draft, files: { ...draft.files, 'index.html': 'v2' } } })
  })
})
