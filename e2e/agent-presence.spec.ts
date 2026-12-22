import { expect, test, type Page } from '@playwright/test'

/** Several agents work through requests on works that people have open. */
async function studio(page: Page) {
  const { activeProject, workspaces } = await (await page.request.post('/api/session', { data: { name: '小林' } })).json()
  const issued = await (await page.request.post(`/api/workspaces/${workspaces[0].id}/tokens`, { data: { name: 'Claude Code · 笔记本' } })).json()
  const token = issued.token ?? issued.code
  const send = async (path: string, method: string, data: object, agent?: string): Promise<any> => {
    const response = await fetch(new URL(path, page.url() === 'about:blank' ? test.info().project.use.baseURL : page.url()), {
      method, body: JSON.stringify(data),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(agent && { 'X-Inkflow-Agent': encodeURIComponent(agent) }) },
    })
    expect(response.ok, await response.clone().text()).toBe(true)
    return response.json()
  }
  return { activeProject, send }
}
const agents = (page: Page) => page.locator('.ink-face.is-agent')
const seat = (page: Page, label: string) => page.locator('.ink-face.is-agent[title^="' + label + '"]')

test('两个 agent 同时改一份文档，打开的人看到名字、位置和正在做什么，版本记录写明是谁的 agent', async ({ page }) => {
  const { send } = await studio(page)
  const { id, revision } = await send('/api/compose', 'POST', { title: '活动方案', kind: 'document', blocks: ['集合时间待定。', '路线待定。', '雨天改期。'].map(text => ({ type: 'paragraph', text })) })
  await page.goto('/room/' + id)
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  await expect(agents(page)).toHaveCount(0)
  const first = await send(`/api/rooms/${id}/composition`, 'PATCH', { revision, changes: [{ op: 'splice', index: 0, deleteCount: 1, blocks: [{ type: 'paragraph', text: '早上六点四十集合。' }] }] })
  await send(`/api/rooms/${id}/composition`, 'PATCH', { revision: first.revision, changes: [{ op: 'splice', index: 1, deleteCount: 1, blocks: [{ type: 'paragraph', text: '先去芦苇荡，再去鱼鳞亭。' }] }] }, 'Codex')
  const carets = page.locator('.collaboration-carets__caret.is-agent')
  // Without a stated name the sign-in label is used, without the computer's name.
  await expect(carets.filter({ hasText: 'Claude Code' })).toBeVisible()
  await expect(carets.filter({ hasText: 'Codex' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '文档正文' }).locator('p', { hasText: '鱼鳞亭' }).locator('.is-agent')).toHaveText('Codex')
  await expect(seat(page, 'Claude Code正在改')).toBeVisible()
  await expect(seat(page, 'Codex正在改')).toBeVisible()
  // Agents have their own shape of picture and are not counted among the people.
  await expect(page.locator('.ink-face:not(.is-agent)')).toHaveCount(0)
  await expect(page.getByRole('group', { name: /^在线：/ })).toHaveAccessibleName(/Codex正在改/)
  const history = await (await page.request.get(`/api/rooms/${id}/history`)).json()
  expect(JSON.stringify(history)).toContain('Codex（小林）')
})

test('agent 在白板上改了哪些图形，光标就走到哪些图形，30 秒没有动静后离开', async ({ page }) => {
  await page.clock.install()
  const { send } = await studio(page)
  const { id, revision } = await send('/api/compose', 'POST', { title: '报名流程', kind: 'board', shapes: [{ id: 'open', type: 'rect', x: 80, y: 120, text: '打开链接' }] })
  await page.goto('/room/' + id)
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  await send(`/api/rooms/${id}/composition`, 'PATCH', { revision, changes: [
    { op: 'add', shape: { id: 'pick', type: 'rect', x: 380, y: 120, text: '选时段' } },
    { op: 'add', shape: { id: 'line', type: 'arrow', from: 'open', to: 'pick' } },
  ] }, 'Codex')
  await expect(page.locator('.ink-pointer.is-agent')).toHaveAccessibleName('Codex 的光标')
  await expect(page.locator('[data-selected-by="Codex"]')).toHaveCount(1)
  await page.clock.fastForward(40_000)
  await expect(page.locator('.ink-pointer.is-agent')).toHaveCount(0)
  await expect(agents(page)).toHaveCount(0)
})

test('agent 更新网页、回复评论时，页面和讨论都写明是 agent', async ({ page }) => {
  const { send } = await studio(page)
  const html = (text: string) => ({ title: '报名页', kind: 'html', files: { 'index.html': `<h1>${text}</h1>` } })
  const { id, revision } = await send('/api/rooms', 'POST', html('陶艺课'))
  await page.goto('/room/' + id)
  await expect(page.frameLocator('iframe').first().getByRole('heading')).toHaveText('陶艺课')
  await expect(page.getByRole('complementary', { name: 'inkFlow' })).toBeVisible()
  await expect.poll(async () => {
    const { revision: now } = await (await page.request.get('/api/rooms/' + id)).json()
    return now
  }).toBe(revision)
  await send('/api/rooms/' + id, 'PUT', { revision, draft: html('周六陶艺课') }, 'Cursor')
  await expect(page.getByRole('status').filter({ hasText: 'Cursor 更新了作品' })).toBeVisible()
  await expect(page.frameLocator('iframe').first().getByRole('heading')).toHaveText('周六陶艺课')
  const asked = await (await page.request.post(`/api/rooms/${id}/comments`, { data: { text: '标题再大一点' } })).json()
  await send(`/api/rooms/${id}/comments`, 'POST', { text: '改好了', parentId: asked.id }, 'Claude Code')
  const comments = await (await page.request.get(`/api/rooms/${id}/comments`)).json()
  expect(comments).toEqual([expect.not.objectContaining({ agent: true }), expect.objectContaining({ author: 'Claude Code', agent: true })])
})
