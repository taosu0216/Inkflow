import { test, expect } from '@playwright/test'
import { createWorkspace } from '../sdk/public'

test('不运行脚本也能读到首页、文档和公开作品，撤下后返回 404', async ({ browser, baseURL }) => {
  const { client } = await createWorkspace(baseURL!, '作者')
  const work = await client.compose({ title: '路线', kind: 'document', blocks: [{ type: 'heading', level: 1, text: '周六路线' }, { type: 'paragraph', text: '九点在西门集合' }] })
  await client.publish(work, work.revision)
  const context = await browser.newContext({ javaScriptEnabled: false })
  try {
    const page = await context.newPage()
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('同时做一件作品')
    await page.getByRole('navigation').getByRole('link', { name: '文档' }).click()
    await page.getByRole('main').getByRole('link', { name: '连接 AI 助手' }).click()
    await expect(page.getByText('npx skills add taosu0216/Inkflow --skill inkflow')).toBeVisible()
    await page.setViewportSize({ width: 360, height: 740 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
    expect((await page.goto('/p/' + work.id))!.status()).toBe(200)
    await expect(page.getByText('九点在西门集合')).toBeVisible()
    await client.unpublish(work, work.revision)
    expect((await page.goto('/p/' + work.id))!.status()).toBe(404)
  } finally { await context.close() }
})

test('浏览器里的助手能读改当前作品，看不到发布工具，读者页只能读取', async ({ page }) => {
  // Browsers do not ship this interface yet. The stand-in records what the page offers.
  await page.addInitScript(() => {
    const tools = new Map<string, any>()
    Object.assign(window, { offered: tools, toolManager: { registerTool: async (tool: any, options: { signal: AbortSignal }) => {
      if (tools.has(tool.name)) throw new Error('duplicate')
      tools.set(tool.name, tool)
      options.signal.addEventListener('abort', () => tools.delete(tool.name))
    } } })
  })
  await page.request.post('/api/session', { data: {} })
  const work = await (await page.request.post('/api/compose', { data: { title: '路线', kind: 'document', blocks: [{ type: 'paragraph', text: '九点集合' }] } })).json()
  await page.goto('/room/' + work.id)
  const names = () => page.evaluate(() => [...(window as any).offered.keys()] as string[])
  const call = (name: string, input: object) => page.evaluate(([name, input]) => (window as any).offered.get(name).execute(input), [name, input] as const)
  await expect.poll(names).toContain('patch_composition')
  expect((await names()).filter(name => /publish|restore|remove|write_room/.test(name))).toEqual([])
  expect(await call('read_composition', {})).toMatchObject({ revision: 1 })
  await call('patch_composition', { revision: 1, changes: [{ op: 'splice', index: 0, deleteCount: 1, blocks: [{ type: 'paragraph', text: '十点集合' }] }] })
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText('十点集合')
  await expect(call('patch_composition', { revision: 1, changes: [] })).rejects.toThrow(/新版本/)
  expect((await page.request.post('/api/rooms/' + work.id + '/publish', { data: { revision: 2 } })).ok()).toBe(true)
  await page.goto('/p/' + work.id)
  await expect.poll(names).toEqual(['read_page'])
  expect(await call('read_page', {})).toMatchObject({ text: expect.stringContaining('十点集合') })
})
