import { execFile, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createWorkspace, type InkflowClient } from '../sdk/public'

const origin = process.env.ROOM_TEST_URL, tool = resolve('packages/cli/inkflow.mjs')
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

describe.skipIf(!origin)('an agent hands over a review and acts on the answer', () => {
  let folder: string, client: InkflowClient, token: string
  const env = () => ({ ...process.env, HOME: folder, XDG_CONFIG_HOME: join(folder, '.config'), INKFLOW_ORIGIN: origin, INKFLOW_CREATE_KEY: token, INKFLOW_AGENT: 'Codex' })
  const run = (args: string[], stdin?: string) => new Promise<any>((done, fail) => {
    const child = execFile(process.execPath, [tool, ...args], { cwd: folder, env: env(), timeout: 25000 }, (error, stdout, stderr) => {
      if (error) fail(Object.assign(Error(stderr), { answer: stderr && JSON.parse(stderr) })); else done(stdout.startsWith('{') ? JSON.parse(stdout) : stdout)
    })
    if (stdin !== undefined) child.stdin!.end(stdin)
  })
  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'inkflow-review-'))
    ;({ client, token } = await createWorkspace(origin!, '小林'))
  })
  afterAll(() => rmSync(folder, { recursive: true, force: true }))

  it('uploads pictures and CSV rows, waits for the person, then reads decisions and edits once', async () => {
    writeFileSync(join(folder, 'side.png'), png)
    writeFileSync(join(folder, 'todo.csv'), 'id,事项,级别\na,登录,高\n')
    const file = join(folder, 'plan.json')
    writeFileSync(file, JSON.stringify({ kind: 'document', title: '评审', blocks: [{ type: 'paragraph', text: '开头' },
      { type: 'gallery', id: 'layout', question: '哪种布局？', options: [{ id: 'side', label: '侧栏', image: 'side.png' }, { id: 'tabs', label: '标签', text: '标签页' }] },
      { type: 'records', id: 'todo', csv: 'todo.csv', columns: [{ id: 'level', label: '级别', type: 'select', options: ['高', '低'], editable: true }] }] }))
    const pushed = await run(['push', 'plan.json']), room = { id: pushed.id, key: '' }
    expect(pushed.next).toContain('--wait')
    const { composition } = await client.composition(room) as { composition: any }
    expect(composition.blocks[1].options[0].image).toMatch(/^asset:/)
    expect(composition.blocks[2].rows).toEqual([{ id: 'a', c2: '登录', level: '高' }])
    expect((await client.image(room, composition.blocks[1].options[0].image)).size).toBe(png.length)
    expect((await run(['push', 'plan.json'])).unchanged).toBe(true)

    let finished = false
    const waiting = run(['review', 'plan.json', '--wait', '20']).finally(() => { finished = true })
    await client.decide(room, 'layout', 'pick', 'tabs', { note: '更宽' })
    await client.decide(room, 'todo/a/level', 'cell', '低')
    await client.comment(room, '标题再短一点', { author: '小林' })
    await new Promise(done => setTimeout(done, 5000))
    // Choosing is not deciding yet. The agent must not start on a half-finished review.
    expect(finished).toBe(false)
    await client.submitFeedback(room, { note: '按这个做' })
    const answer = await waiting
    expect(answer.rounds).toMatchObject([{ note: '按这个做', decisions: [{ label: '标签', note: '更宽' }, { name: '登录', before: '高', after: '低' }] }])
    expect(answer.comments).toMatchObject([{ text: '标题再短一点' }])
    expect((await client.feedback(room)).rounds[0].receivedBy).toBe('Codex')
    expect((await run(['review', 'plan.json'])).submitted).toBe(false)
    expect(await run(['hook'], '{}')).toBe('')

    await client.patchComposition(room, [{ op: 'splice', index: 0, deleteCount: 1, blocks: [{ type: 'paragraph', text: '改过的开头' }] }], pushed.revision)
    expect((await run(['changes', 'plan.json'])).changes).toEqual([{ block: 0, before: ['开头'], after: ['改过的开头'] }])
    await client.decide(room, 'layout', 'pick', 'side')
    await client.submitFeedback(room)
    expect(await run(['hook'], JSON.stringify({ cwd: folder }))).toContain('plan.json：1 轮评审已提交')
  }, 60000)

  it('refreshes data on top of someone else’s edit, and keeps the chart when a script fails', async () => {
    mkdirSync(join(folder, 'sources'), { recursive: true })
    writeFileSync(join(folder, 'sources', 'visits.mjs'), 'console.log(JSON.stringify({ x: ["一", "二"], series: [{ name: "访问", values: [4, 6] }], type: "embed", html: "<b>" }))')
    writeFileSync(join(folder, 'sources', 'broken.mjs'), 'console.error("连不上数据库"); process.exit(3)')
    const chart = (id: string, source: string) => ({ type: 'chart', id, source, form: 'line', x: ['一'], series: [{ name: '访问', values: [1] }] })
    writeFileSync(join(folder, 'report.json'), JSON.stringify({ kind: 'document', title: '周报', blocks: [{ type: 'paragraph', text: '说明' }, chart('good', 'visits'), chart('bad', 'broken')] }))
    const { id, revision } = await run(['push', 'report.json'])
    await client.patchComposition({ id, key: '' }, [{ op: 'splice', index: 0, deleteCount: 1, blocks: [{ type: 'paragraph', text: '别人写的说明' }] }], revision)
    const result = await run(['refresh', 'report.json'])
    expect(result).toMatchObject({ updated: ['good'], failed: [{ source: 'broken', message: expect.stringContaining('连不上数据库') }] })
    const { composition } = await client.composition({ id, key: '' }) as { composition: any }
    expect(composition.blocks[0].text).toBe('别人写的说明')
    expect(composition.blocks[1]).toMatchObject({ type: 'chart', x: ['一', '二'], series: [{ values: [4, 6] }] })
    expect(composition.blocks[1].html).toBeUndefined()
    expect(composition.blocks[2]).toMatchObject({ x: ['一'] })
    await expect(run(['refresh', 'report.json', '--only', 'broken'])).rejects.toMatchObject({ answer: { code: 'source_failed' } })
  }, 40000)

  it('adds a comment button to a local page without exposing the credential', async () => {
    const site = createServer((_, response) => response.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "script-src 'none'" }).end('<body><button>保存</button></body>'))
    await new Promise<void>(done => site.listen(0, '127.0.0.1', done))
    const child = spawn(process.execPath, [tool, 'preview', 'localhost:' + (site.address() as { port: number }).port], { cwd: folder, env: env() })
    try {
      const { url, work } = await new Promise<{ url: string; work: string }>((done, fail) => { child.stdout.once('data', data => done(JSON.parse(String(data)))); child.once('exit', fail) })
      const page = await (await fetch(url)).text(), notes = new URL('/__inkflow/comments', url)
      expect(page).toContain('inkflow-notes')
      expect(page).not.toContain(token)
      const post = (headers: Record<string, string>) => fetch(notes, { method: 'POST', headers, body: JSON.stringify({ text: '按钮太小', page: '/', selector: 'button', words: '保存', x: .5, y: .5, components: ['SaveButton', 'App'] }) })
      expect((await post({})).status).toBe(403)
      expect((await post({ 'X-Inkflow-Preview': '1' })).status).toBe(201)
      const [saved] = (await run(['review', work, '--peek'])).comments
      expect(saved).toMatchObject({ text: '按钮太小', place: { page: '/', element: 'button', text: '保存', source: '组件 SaveButton < App' } })
      expect((await client.comments({ id: work, key: '' }))[0].agent).toBeUndefined()
    } finally { child.kill(); site.close() }
  }, 30000)
})
