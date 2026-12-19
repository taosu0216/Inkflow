import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { build } from 'esbuild'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'

const fixture = `
import { createRuntime } from './src/functions'

export default {
  async fetch(request, env) {
    const { viewer, code, path, input, version } = await request.json()
    return createRuntime(env.LOADER)({
      version, code, path, input,
      data: async command => {
        if (command.collection === 'denied') return Response.json({error:'forbidden', detail:'host only'}, {status:403})
        if (command.ifVersion === 99) return Response.json({error:'conflict'}, {status:409})
        return Response.json([{value:viewer, command}])
      },
      call: async (name, input) => {
        if (name === 'broken') throw Error('private host error')
        return Response.json({name, input})
      },
    })
  }
}
`

const outbound = vi.fn(() => new Response('host network'))
let runtime: Miniflare
beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: { contents: fixture, resolveDir: process.cwd() },
    bundle: true, format: 'esm', platform: 'browser', external: ['cloudflare:workers'], write: false,
  })
  runtime = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', workers: [{
      name: 'runtime-test', script: outputFiles[0].text, modules: true, compatibilityDate: '2026-06-01',
      workerLoaders: { LOADER: {} }, outboundService: outbound, bindings: { PRIVATE_BINDING: 'host only' },
    }],
  }))
}, 20000)
afterAll(async () => { await runtime?.dispose() })

async function invoke(code: string, viewer = 'guest', path = '/check', version = 'same-package', input: unknown = { n: 2 }) {
  return runtime.dispatchFetch('https://host.invalid/', {
    method: 'POST', headers: { Authorization: 'Bearer secret', Cookie: 'private=value' },
    body: JSON.stringify({ viewer, code, path, version, input }),
  })
}

const source = (handler: string) => 'export default { async fetch(request, env) { ' + handler + ' } }'

describe('isolated server.js under workerd', () => {
  it('runs an ES module with only the supplied path, JSON body, and declared host methods', async () => {
    const code = source(`
      const body = await request.json()
      const api = env.inkflow
      const rows = await api.data.put('votes', 'key', body, 3)
      await api.data.remove('votes', 'key', 4)
      const rpc = await api.call('query.release', {query:body.n})
      return Response.json({url:request.url,method:request.method,headers:[...request.headers.keys()], rows,rpc},
        {status:201, headers:{'Set-Cookie':'wrong=true', 'X-Private':'private'}})
    `)
    const result = await invoke(code, 'viewer', '/example?page=1')
    expect(result.status).toBe(201)
    expect(result.headers.has('Set-Cookie')).toBe(false)
    expect(result.headers.has('X-Private')).toBe(false)
    const body = await result.json() as { headers: string[] }
    expect(body.headers).not.toContain('authorization')
    expect(body.headers).not.toContain('cookie')
    expect(body).toMatchObject({
      method: 'POST', url: 'https://artifact.internal/example?page=1',
      rows: [{ value: 'viewer', command: { op: 'put', collection: 'votes', key: 'key', value: {n: 2}, ifVersion: 3 } }],
      rpc: { name: 'query.release', input: { query: 2 } },
    })
  })

  it('keeps module globals and callback identity private across sequential and concurrent viewers', async () => {
    const code = `let firstVisitor
      export default {async fetch(request, env) {
        firstVisitor ??= (await env.inkflow.data.list('notes'))[0].value
        return Response.json({firstVisitor})
      }}`
    const run = async (viewer: string) => (await invoke(code, viewer)).json()
    expect(await run('previous')).toEqual({firstVisitor:'previous'})
    expect(await Promise.all(['left','right'].map(run))).toEqual([{firstVisitor:'left'}, {firstVisitor:'right'}])
    const other = await invoke(source('return Response.json(7)'), 'previous', '/', 'different-package')
    expect(await other.json()).toBe(7)
  })

  it('blocks outbound requests, does not expose host bindings, and bounds RPC calls', async () => {
    const response = await invoke(source(`
      let network = false
      try { await fetch('https://outbound.invalid/'); network = true } catch {}
      let calls = 0
      try { for (;calls<32;calls++) await env.inkflow.data.list('notes') } catch {}
      return Response.json({network, calls, bindings:Object.keys(env)})
    `))
    expect(response.ok).toBe(true)
    const result = await response.json() as {calls: number}
    expect(result).toMatchObject({network:false, bindings:['inkflow']})
    expect(result.calls).toBeGreaterThan(0)
    expect(result.calls).toBeLessThan(32)
    expect(outbound).not.toHaveBeenCalled()
  })

  it('propagates authorized command failures without exposing host exceptions or response headers', async () => {
    const forbidden = await invoke(source("return Response.json(await env.inkflow.data.list('denied'))"))
    expect(forbidden.status).toBe(403)
    expect(await forbidden.json()).toEqual({error:'forbidden'})
    const stale = await invoke(source("return Response.json(await env.inkflow.data.remove('votes','v',99))"))
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({error:'conflict'})
    const failed = await invoke(source("return Response.json(await env.inkflow.call('broken',{}))"))
    expect(failed.ok).toBe(false)
    expect(await failed.text()).not.toContain('private host error')
  })

  it('rejects invalid paths, non-JSON output, invalid modules and oversized responses', async () => {
    const ok = source('return Response.json(true)')
    expect((await invoke(ok, 'guest', '//other.invalid/')).status).toBe(400)
    expect((await invoke(ok, 'guest', 'https://other.invalid/')).status).toBe(400)
    const plain = await invoke(source('return new Response("unsupported")'))
    expect(plain.ok).toBe(false)
    const broken = await invoke('export default { fetch( ')
    expect(broken.ok).toBe(false)
    const large = await invoke(source("return Response.json('x'.repeat(1100000))"))
    expect(large.status).toBe(413)
  })
})
