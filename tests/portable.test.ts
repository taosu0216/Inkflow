import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'

const entry = `
import { portableRuntime } from './src/portable'
export default {
  async fetch(request) {
    const { code, viewer } = await request.json()
    return portableRuntime({
      version: 'same-package', path: '/hello?lang=zh', code, input: { count: 3 },
      data: async command => {
        if (command.ifVersion === 1) return Response.json({error:'conflict'}, {status:409})
        return Response.json([{ command, value:viewer }])
      },
      call: async (name, input) => {
        if (name === 'private') throw Error('host-only detail')
        if (name === 'slow') await new Promise(resolve => setTimeout(resolve, 20))
        return Response.json({name, input})
      },
    })
  }
}
`
let runtime: Miniflare
beforeAll(async () => {
  const wasmPath = createRequire(import.meta.url).resolve('@jitl/quickjs-wasmfile-release-sync/wasm')
  const { outputFiles } = await build({
    stdin: { contents: entry, resolveDir: process.cwd() },
    bundle: true, format: 'esm', platform: 'browser', conditions: ['workerd'], write: false,
    plugins: [{ name: 'workerd-wasm', setup(build) {
      build.onResolve({ filter: /^\.\/engine\.generated\.wasm$/ }, () =>
        ({ path: './engine.wasm', external: true }))
    } }],
  })
  runtime = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', workers: [{
      name: 'portable-test', compatibilityDate: '2026-06-01',
      modules: [
        { type: 'ESModule', path: 'index.js', contents: outputFiles[0].text },
        { type: 'CompiledWasm', path: 'engine.wasm', contents: readFileSync(wasmPath) },
      ],
      bindings: { PRIVATE_BINDING: 'host only' },
    }],
  }))
}, 20000)
afterAll(async () => { await runtime?.dispose() })

function run(code: string, viewer = 'guest') {
  return runtime.dispatchFetch('https://host.invalid/', {
    method: 'POST', headers: { Authorization: 'Bearer fixture' }, body: JSON.stringify({ code, viewer }),
  })
}

const source = (handler: string) => 'export default { async fetch(request, env) { ' + handler + ' } }'

describe('QuickJS worker backend', () => {
  it('supports async modules, JSON, nested promise jobs and concurrent calls', async () => {
    const result = await run('const n = await Promise.resolve(2);' + source(`
      const body = await request.json()
      const {data, call} = env.inkflow
      const [a, b] = await Promise.all([call('slow',{n}), call('sample', body)])
      const rows = await data.put('notes', 'key', a.input.n + b.input.count, 7)
      return Response.json({ url:request.url, method:request.method, rows }, {status:201})
    `))
    expect(result.status).toBe(201)
    expect(await result.json()).toMatchObject({
      url: 'https://artifact.internal/hello?lang=zh', method: 'POST',
      rows: [{ value:'guest', command:{ op:'put', collection:'notes', key:'key', value:5, ifVersion:7 } }],
    })
  })

  it('keeps separate heaps and credentials across interleaved requests', async () => {
    const code = `let who = null;` + source(`
      const rows = await env.inkflow.data.list('mine')
      await env.inkflow.call('slow', {})
      who ??= rows[0].value
      return Response.json({who, network: typeof fetch, host:typeof process, api:Object.keys(env), text:await request.text()})
    `)
    const results = await Promise.all(['left', 'right', 'another'].map(async viewer => (await run(code, viewer)).json()))
    expect(results).toEqual(['left', 'right', 'another'].map(who => ({
      who, network: 'undefined', host: 'undefined', api:['inkflow'], text:'{"count":3}',
    })))
  })

  it('bounds jobs, CPU, and memory, then runs another request', async () => {
    for (const handler of [
      'while (true) {}',
      'while (true) { await Promise.resolve() }',
      'await new Promise(() => {})',
      "return Response.json('x'.repeat(16 * 1024 * 1024))",
    ]) {
      expect((await run(source(handler))).ok).toBe(false)
    }
    const recovered = await run(source('return Response.json({ok:true})'))
    expect(await recovered.json()).toEqual({ok:true})
  })

  it('rejects imports and non-JSON results, preserves conflicts and hides host error details', async () => {
    const imported = await run("import secret from 'host'; export default secret")
    expect(imported.ok).toBe(false)
    expect((await run(source("return new Response('not-json')"))).ok).toBe(false)
    const conflict = await run(source("return Response.json(await env.inkflow.data.remove('items','key',1))"))
    expect(conflict.status).toBe(409)
    const hidden = await run(source("return Response.json(await env.inkflow.call('private',{}))"))
    expect(hidden.status).toBe(503)
    expect(await hidden.text()).not.toContain('host-only detail')
  })

  it('disposes abandoned callbacks and leaves later requests usable', async () => {
    const fast = await run(source(`
      void env.inkflow.call('slow', {})
      return Response.json('done')
    `))
    expect(await fast.json()).toBe('done')
    const next = await run(source(`return Response.json(await env.inkflow.call('slow',{}))`))
    expect(await next.json()).toEqual({ name: 'slow', input: {} })
  })
})
