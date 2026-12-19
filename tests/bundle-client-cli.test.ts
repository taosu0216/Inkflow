import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { unzipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'

const exec = promisify(execFile)
const roots: string[] = []
function work() {
  const root = mkdtempSync(join(tmpdir(), 'inkflow-pack-'))
  roots.push(root)
  mkdirSync(join(root, 'dist'))
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'dist/index.html'), '<h1>作品</h1>')
  writeFileSync(join(root, 'src/app.tsx'), 'export const answer = 42')
  writeFileSync(join(root, '.env'), 'SKIP_ME=true')
  writeFileSync(join(root, '.gitignore'), '.inkflow.local.json*\n')
  return root
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

async function run(args: string[], env: Record<string, string> = {}, fail = false) {
  const result = await exec(process.execPath, ['sdk/bundle.ts', ...args], { env: { PATH: process.env.PATH, ...env } })
    .catch(error => error)
  expect(Boolean(result.code)).toEqual(fail)
  expect(result.stdout + result.stderr).not.toContain('private-')
  return JSON.parse(fail ? result.stderr : result.stdout)
}

it('packages the build and sources, refuses to replace an existing ZIP or follow linked files', async () => {
  const dir = work()
  const output = join(dir, 'release.zip')
  await run(['pack', dir, output])
  expect(Object.keys(unzipSync(readFileSync(output))).sort()).toEqual(['dist/index.html', 'src/app.tsx'])
  await run(['pack', dir, output], {}, true)
  symlinkSync(join(dir, '.env'), join(dir, 'src/link.ts'))
  await run(['check', dir], {}, true)
})

it('round trips the editable archive and refuses to publish edits which have not been saved', async () => {
  const dir = work()
  const destination = join(dir, 'copy')
  let revision = 1
  let archive: Buffer
  let published = 0
  const uuid = 'fdc7e6da-699f-4d84-8418-68a826f7f402'
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const reply = (data: unknown) => res.end(JSON.stringify(data))
    if (req.headers.authorization !== 'Bearer ' + (url.pathname === '/api/bundles' ? 'private-create' : 'private-edit')) {
      res.statusCode = 403
      return reply({})
    }
    if (url.pathname === '/api/bundles') {
      archive = Buffer.concat(chunks)
      return reply({ id: 'room', key: 'private-edit', revision })
    }
    if (url.pathname === '/api/rooms/room') return reply({
      revision, draft: { kind: 'bundle', title: '一日漫游', files: {
        'inkflow.bundle.json': JSON.stringify({ id: uuid, server: false, files: 2, bytes: archive.length }),
      } },
    })
    if (url.pathname.endsWith('/bundle') && req.method === 'GET' && url.searchParams.get('source') === '1')
      return res.end(archive)
    if (req.method === 'PUT' && Number(url.searchParams.get('revision')) === revision) {
      archive = Buffer.concat(chunks)
      return reply({ id: 'room', revision: ++revision })
    }
    if (url.pathname.endsWith('/publish') && JSON.parse(Buffer.concat(chunks).toString()).revision === revision) {
      published++
      return reply({ revision })
    }
    res.statusCode = 409
    return reply({})
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const env = { INKFLOW_ORIGIN: 'http://127.0.0.1:' + (server.address() as { port: number }).port,
      INKFLOW_CREATE_KEY: 'private-create' }
    await run(['push', dir, '一日漫游'], env)
    await run(['pull', destination, dir], env)
    expect(readFileSync(join(destination, 'src/app.tsx'), 'utf8')).toBe('export const answer = 42')
    writeFileSync(join(dir, 'dist/index.html'), '<p>修改</p>')
    await run(['publish', dir], env, true)
    expect(published).toBe(0)
    await run(['push', dir], env)
    await run(['push', destination], env, true)
    await run(['publish', dir], env)
    expect(published).toBe(1)
  } finally {
    server.close()
  }
}, 20000)
