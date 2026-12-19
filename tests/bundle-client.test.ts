import { afterEach, describe, expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { readArchive, uploadBundle, downloadBundle } from '../sdk/archive'
import { InkflowClient } from '../sdk/client'
import { prepareResources, resolveFile } from '../web/bundle/modules'

const bytes = strToU8
const index = { 'dist/index.html': bytes('<h1>Hello</h1>') }
const uuid = 'fdc7e6da-699f-4d84-8418-68a826f7f402'
const client = new InkflowClient('https://example.org')

afterEach(() => vi.unstubAllGlobals())

describe('frontend bundle', () => {
  it('exposes only published assets and resolves imports from nested HTML files', () => {
    const packed = zipSync({ ...index, 'src/App.jsx': bytes('author'), 'server.js': bytes('server'),
      'dist/assets/icon.svg': bytes('<svg/>') })
    const files = readArchive(packed, true)
    expect(Object.keys(files).sort()).toEqual(['dist/assets/icon.svg', 'dist/index.html'])
    expect(resolveFile(files, '../assets/icon.svg?v=3', 'dist/pages/doc.html')).toBe('dist/assets/icon.svg')
    expect(resolveFile(files, '/assets/icon.svg', 'dist/pages/doc.html')).toBe('dist/assets/icon.svg')
    for (const name of ['../../server.js', '/src/App.jsx', 'https://example.org/assets/icon.svg', '//example.org/index.html', 'data:,test'])
      expect(resolveFile(files, name, 'dist/index.html')).toBeUndefined()
  })

  it('opens an uncompressed frontend served by the host without increasing the upload limit', () => {
    const packed = zipSync({ ...index, 'dist/sound.mp3': new Uint8Array(5 * 1024 * 1024) }, { level: 0 })
    expect(() => readArchive(packed)).toThrow()
    expect(readArchive(packed, true)['dist/sound.mp3'].byteLength).toBe(5 * 1024 * 1024)
  })

  it('rejects unsafe and oversized entries before extracting archives', () => {
    for (const name of ['dist/../secrets', 'src/.env.test', 'dist/creds.key', '/tmp/out', 'src/a\\b', 'src/.git/config']) {
      expect(() => readArchive(zipSync({ ...index, [name]: bytes('not allowed') }))).toThrow()
    }
    const files = Object.fromEntries(Array.from({ length: 256 }, (_, i) => ['src/file' + i, bytes('')]))
    expect(() => readArchive(zipSync({ ...index, ...files }))).toThrow()
    expect(() => readArchive(zipSync({ 'dist/not-an-entry.html': bytes('') }))).toThrow()
    expect(() => readArchive(zipSync({ ...index, 'dist/data.bin': new Uint8Array(12 * 1024 * 1024) }))).toThrow()
  })

  it('reports invalid optional server entries and access declarations before upload', () => {
    for (const server of [new Uint8Array(1024 * 1024 + 1), new Uint8Array([0xfe, 0xff])]) {
      expect(() => readArchive(zipSync({ ...index, 'server.js': server }))).toThrow()
    }
    expect(() => readArchive(zipSync({ ...index, 'inkflow.json': bytes('{"permissions":"all"}') }))).toThrow()
  })

  it('handles circular imports, dynamic chunks and nested CSS URLs without external requests', () => {
    const bundle = prepareResources({
      ...index,
      'dist/assets/main.js': bytes('import "./lib.js"; const lazy = import("./lib.js"); const logo="/mark.svg"'),
      'dist/assets/lib.js': bytes('export { x } from "./main.js"'),
      'dist/styles/theme.css': bytes('body{background:url("../mark.svg#symbol")}'),
      'dist/mark.svg': bytes('<svg/>'),
    })
    const decode = (url: string) => Buffer.from(url.split(',')[1], 'base64').toString()
    const main = decode(bundle.imports['inkflow/assets/main.js'])
    expect(main).toContain('import "inkflow/assets/lib.js"')
    expect(main).toContain('import("inkflow/assets/lib.js")')
    expect(main).toContain('data:image/svg+xml;base64,')
    expect(decode(bundle.imports['inkflow/assets/lib.js'])).toContain('inkflow/assets/main.js')
    expect(bundle.css('dist/styles/theme.css')).toContain('data:image/svg+xml;base64,PHN2Zy8+#symbol')
  })

  it('keeps generated image markup valid when a script quotes its HTML with double quotes', () => {
    const bundle = prepareResources({ ...index, 'dist/media/cup.svg': bytes('<svg/>') })
    const source = `const markup = "<img src='/media/cup.svg?preview#detail'>"`
    const result = bundle.script(source, 'dist/index.html')
    expect(() => JSON.parse(result.slice('const markup = '.length))).not.toThrow()
    expect(result).toContain('data:image/svg+xml;base64,PHN2Zy8+#detail')
  })
})

it('sends creation or room credentials only to the target service and never to the public frontend', async () => {
  const data = zipSync(index)
  const request = vi.fn(async (url: string, options: RequestInit) => (
    options.method === 'GET' ? new Response(data) : Response.json({ id: 'work', revision: 2, key: '' })
  ))
  vi.stubGlobal('fetch', request)
  await uploadBundle(client, data, { title: '预算表', grant: 'private-create', project: 'base' })
  await uploadBundle(client, data, { title: '更新', room: { id: 'work', key: 'private-edit' }, revision: 1 })
  await downloadBundle(client, uuid, { publishedId: 'work' })
  const [[create, first], [update, second], [published, third]] = request.mock.calls
  expect(new URL(create).searchParams.get('project')).toBe('base')
  expect(new URL(update).searchParams.get('revision')).toBe('1')
  expect([first.method, second.method, third.method]).toEqual(['POST', 'PUT', 'GET'])
  expect([first, second, third].map(item => new Headers(item.headers).get('Authorization')))
    .toEqual(['Bearer private-create', 'Bearer private-edit', null])
  expect(published).toBe('https://example.org/api/p/work/bundle?version=' + uuid)
  expect(third.credentials).toBe('omit')
})
