import { test as base, expect, type Page } from '@playwright/test'

const test = base.extend<{ peer: Page }>({
  peer: async ({ browser }, use) => {
    const context = await browser.newContext()
    try { await use(await context.newPage()) }
    finally { await context.close() }
  },
})
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const saved = (page: Page) => expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
const body = (page: Page) => page.getByRole('textbox', { name: '文档正文' })
const heading = (level: number, text: string) => ({ type: 'heading', level, text })
const text = (text: string) => ({ type: 'paragraph', text })

async function open(page: Page, blocks: object[], peer?: Page, access = 'edit') {
  expect((await page.request.post('/api/session', { data: {} })).ok()).toBe(true)
  const response = await page.request.post('/api/compose', { data: { kind: 'document', title: '搬家安排', blocks } })
  expect(response.ok()).toBe(true)
  const { id } = await response.json()
  await page.goto('/room/' + id)
  await saved(page)
  if (peer) {
    const { key } = await (await page.request.post('/api/rooms/' + id + '/invite', { data: { access } })).json()
    await peer.goto('/room/' + id + '#edit=' + key)
    await saved(peer)
  }
  return id as string
}

async function hover(page: Page, name: string) {
  const box = (await body(page).getByRole('heading', { name }).boundingBox())!
  await page.mouse.move(box.x + 20, box.y + box.height / 2)
  await page.mouse.move(box.x + 28, box.y + box.height / 2)
  await expect(button(page, '段落操作')).toBeVisible()
}

test('用斜杠菜单插入表格并增加一行，同伴看到同样的表格', async ({ page, peer }) => {
  await open(page, [text('搬家前')], peer)
  await body(page).getByText('搬家前').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/bg')
  const menu = page.getByRole('listbox')
  await expect(menu.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  await page.keyboard.insertText('物品')
  await page.keyboard.press('Tab')
  await page.keyboard.insertText('谁来搬')
  await expect(body(peer).getByRole('columnheader', { name: '谁来搬' })).toBeVisible()
  await button(page, '在下方加一行').click()
  await expect(body(peer).getByRole('row')).toHaveCount(4)
  await expect(body(page)).not.toContainText('/bg')
})

test('粘贴 Markdown 变成标题、待办和表格，代码块内保持原文', async ({ page }) => {
  await open(page, [text('')])
  const paste = (value: string) => body(page).evaluate((node, value) => {
    const data = new DataTransfer()
    data.setData('text/plain', value)
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, value)
  await body(page).click()
  await paste('## 分工\n\n- [x] 打包书\n- [ ] 约货车\n\n| 日期 | 事项 |\n| --- | --- |\n| 周六 | 装车 |')
  await expect(body(page).getByRole('heading', { name: '分工' })).toBeVisible()
  await expect(body(page).getByRole('checkbox')).toHaveCount(2)
  await expect(body(page).getByRole('checkbox').first()).toBeChecked()
  await expect(body(page).getByRole('cell', { name: '装车' })).toBeVisible()
  await saved(page)
  await page.reload()
  await expect(body(page).getByRole('cell', { name: '装车' })).toBeVisible()
})

test('同伴在选择题里选定答案，双方看到结果并可撤销', async ({ page, peer }) => {
  await open(page, [{ type: 'paragraph', text: [{ text: '出发时间：' }, { choice: { id: 'time', options: ['早上', '下午'], recommend: '早上' } }] }], peer)
  await button(peer, '待选择').click()
  await expect(peer.getByText('推荐', { exact: true })).toBeVisible()
  await peer.getByRole('button', { name: /^下午/ }).click()
  await expect(button(page, '已选：下午')).toBeVisible()
  await button(peer, '撤销').click()
  await expect(button(page, '待选择')).toBeVisible()
})

test('更换主题后同伴同步，流程图和读者视角正常', async ({ page, peer }) => {
  await open(page, [heading(1, '搬家'), { type: 'code', language: 'mermaid', text: 'flowchart LR\n  A[打包] --> B[装车]' }], peer)
  await expect(body(page).locator('.ink-diagram img')).toBeVisible()
  await button(page, '模式和主题').click()
  await button(page, '夜读').click()
  await expect(peer.locator('.ink-page')).toHaveAttribute('data-theme', 'night')
  await button(page, '读者视角').click()
  await expect(page.getByRole('toolbar')).toHaveCount(0)
  await expect(page.getByRole('document', { name: '文档正文' })).toBeVisible()
  await button(page, '继续编辑').click()
  await expect(page.getByRole('toolbar', { name: '文档工具' })).toBeVisible()
})

test('折叠只影响自己，读者视角显示全文，本节链接能直接到达', async ({ page, peer, context, browserName }) => {
  test.skip(browserName !== 'chromium', '只有 Chromium 能在测试里授权剪贴板')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const filler = Array.from({ length: 30 }, (_, i) => text('清单第 ' + (i + 1) + ' 项'))
  await open(page, [heading(1, '搬家'), heading(2, '准备'), text('买纸箱'), heading(2, '当天'), ...filler, heading(2, '收尾 & 检查'), text('交钥匙')], peer)
  await hover(page, '准备')
  await button(page, '折叠这一节').click()
  await expect(body(page).getByText('买纸箱')).toBeHidden()
  await expect(body(peer).getByText('买纸箱')).toBeVisible()
  await body(peer).getByText('买纸箱').click()
  await peer.keyboard.insertText('和胶带')
  await expect(body(page).getByText('胶带')).toBeHidden()
  await button(page, '模式和主题').click()
  await button(page, '读者视角').click()
  await expect(page.getByText('胶带')).toBeVisible()
  await button(page, '继续编辑').click()

  await page.getByRole('navigation', { name: '目录' }).hover()
  await button(page, '收尾 & 检查').click()
  await expect(body(page).getByText('交钥匙')).toBeInViewport()
  await page.mouse.move(700, 400)
  await hover(page, '收尾 & 检查')
  await button(page, '段落操作').click()
  await page.getByRole('menuitem', { name: '复制这一节的链接' }).click()
  await expect(page.getByText('已复制')).toBeVisible()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).not.toContain('edit=')
  const again = await context.newPage()
  await again.goto(link)
  await expect(body(again).getByText('交钥匙')).toBeInViewport()
})

test('在正文旁评论、回复和解决，正文不移动', async ({ page, peer }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page, [heading(1, '搬家'), text('周六早上八点楼下集合。')], peer, 'edit')
  // At this width the text keeps a column for comments once the list on the left is closed.
  await button(page, '收起侧边栏').click()
  await expect.poll(async () => (await page.getByRole('complementary', { name: 'inkFlow' }).boundingBox())!.width).toBe(56)
  const before = await body(page).getByText('周六早上').boundingBox()
  await body(peer).getByText('周六早上').click({ clickCount: 3 })
  await button(peer, '评论选中文字').click()
  await peer.keyboard.type('改九点？')
  await peer.keyboard.press('Enter')
  const card = page.getByRole('article')
  await expect(card).toContainText('改九点？')
  await expect(body(page)).not.toContainText('改九点？')
  expect(await body(page).getByText('周六早上').boundingBox()).toEqual(before)
  await card.click()
  await page.getByLabel('回复内容').fill('可以')
  await page.keyboard.press('Enter')
  await expect(peer.getByRole('article')).toContainText('可以')
  await button(page, '标记已解决').click()
  await expect(peer.getByRole('article')).toHaveCount(0)
})

test('手机上工具条、菜单和正文都不超出屏幕', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  await open(page, [heading(1, '搬家'), { type: 'table', rows: [['日期', '事项', '谁来', '备注'], ['周六', '装车', '大家', '带手套']] }])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  await button(page, '模式和主题').click()
  const box = (await page.getByRole('group', { name: '模式和主题' }).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(375)
})

test('选中整个交互块时不弹出文字工具条', async ({ page }) => {
  await open(page, [text('试算'), { type: 'embed', html: '<b>金额</b>', height: 120 }])
  await page.locator('.ink-embed').hover()
  await page.locator('.ink-embed-actions').getByText('交互块', { exact: true }).click()
  await expect(page.locator('.ProseMirror-selectednode')).toHaveCount(1)
  await expect(page.getByRole('group', { name: '所选文字' })).toHaveCount(0)
})
