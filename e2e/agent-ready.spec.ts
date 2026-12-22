import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'

test('新来的助手下载工具，请人批准，做文档，读懂评论指向哪一段，再改好回复', async ({ page, baseURL }) => {
  const root = mkdtempSync(join(tmpdir(), 'inkflow-agent-'))
  const { INKFLOW_CREATE_KEY: _, INKFLOW_PROJECT: __, ...env } = process.env
  const run = (...args: string[]) => new Promise<{ code: number; text: string; data: any }>(done => {
    execFile(process.execPath, ['inkflow.mjs', ...args], { cwd: root, env: { ...env, INKFLOW_ORIGIN: baseURL, XDG_CONFIG_HOME: root } }, (error, stdout, stderr) => {
      const text = stdout || stderr
      let data; try { data = JSON.parse(text) } catch { /* Guides are plain text. */ }
      done({ code: Number(error?.code ?? 0), text, data })
    })
  })
  try {
    writeFileSync(join(root, 'inkflow.mjs'), await (await page.request.get('/inkflow.mjs')).body())
    expect((await run('guide', 'document')).text).toContain('# 写文档')
    writeFileSync(join(root, 'plan.json'), JSON.stringify({ title: '搬迁方案', kind: 'document', blocks: [
      { type: 'heading', level: 1, text: '搬迁方案' }, { type: 'paragraph', text: '周三开始搬迁' }] }))
    const asked = await run('push', 'plan.json')
    expect(asked).toMatchObject({ code: 2, data: { code: 'login_required' } })

    await page.goto(asked.data.url)
    await expect(page.getByLabel('短码')).toHaveText(asked.data.userCode)
    await page.getByRole('button', { name: '批准', exact: true }).click()
    await expect(page.getByRole('heading', { name: '已批准' })).toBeVisible()

    const made = await run('push', 'plan.json')
    expect(made.data).toMatchObject({ ok: true, revision: 1, created: true })
    const shot = await run('shot', 'plan.json', 'plan.png', '--phone')
    if (shot.data.code !== 'no_browser') {
      expect(shot.data).toMatchObject({ ok: true, pageErrors: [] })
      const image = readFileSync(join(root, 'plan.png'))
      expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([390, 844])
    }
    await page.goto(made.data.url)
    const body = page.getByRole('textbox', { name: '文档正文' })
    await body.getByText('周三开始搬迁').click({ clickCount: 3 })
    await page.getByRole('button', { name: '评论选中文字', exact: true }).click()
    await page.getByLabel('评论内容').fill('改成周五')
    await page.getByRole('button', { name: /^(发送|发表|评论)$/ }).filter({ visible: true }).last().click()

    let thread: any
    await expect.poll(async () => { thread = (await run('comments', 'plan.json', '--open')).data.comments[0]; return thread?.text }).toBe('改成周五')
    expect(thread.place).toMatchObject({ block: 1, quote: '周三开始搬迁' })
    writeFileSync(join(root, 'c.json'), JSON.stringify([{ op: 'splice', index: thread.place.block, deleteCount: 1, blocks: [{ type: 'paragraph', text: '周五开始搬迁' }] }]))
    const { data: { revision } } = await run('show', 'plan.json')
    expect((await run('patch', 'plan.json', 'c.json', '--revision', String(revision))).code).toBe(0)
    await run('reply', 'plan.json', thread.id, '已改成周五')
    await expect(body).toContainText('周五开始搬迁')
    await expect(page.getByText('已改成周五')).toBeVisible()
    expect((await run('push', 'plan.json')).data.unchanged).toBe(true)
    await run('resolve', 'plan.json', thread.id)
    expect((await run('comments', 'plan.json', '--open')).data.comments).toEqual([])
  } finally { rmSync(root, { recursive: true, force: true }) }
})
