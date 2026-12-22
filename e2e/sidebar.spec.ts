import { expect, test as base, type Page } from '@playwright/test'
import { members, sidebar } from './side'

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
const width = (page: Page) => sidebar(page).evaluate(node => node.getBoundingClientRect().width)

async function account(page: Page, name = '小林') {
  const response = await page.request.post('/api/session', { data: { name } })
  expect(response.ok()).toBe(true)
  return response.json()
}
async function document(page: Page, title: string, ...paragraphs: string[]) {
  const response = await page.request.post('/api/compose', { data: { kind: 'document', title, blocks: paragraphs.map(text => ({ type: 'paragraph', text })) } })
  expect(response.ok(), await response.text()).toBe(true)
  return (await response.json()).id as string
}
/** Opens a new document as its owner, once the list has loaded the account. */
async function open(page: Page, ...paragraphs: string[]) {
  await account(page)
  const id = await document(page, '行程', ...paragraphs.length ? paragraphs : ['周六出发'])
  await page.goto('/room/' + id)
  await saved(page)
  await expect(sidebar(page).getByRole('button', { name: members })).toBeVisible()
  return id
}
async function invite(page: Page, id: string, access: string) {
  const { key } = await (await page.request.post('/api/rooms/' + id + '/invite', { data: { access } })).json()
  return '/room/' + id + '#edit=' + key
}

test('展开和收起侧边栏，刷新后记住选择，图标停在原来的高度', async ({ page }) => {
  await account(page)
  await document(page, '另一件作品', '备忘')
  await open(page)
  const list = sidebar(page)
  await expect(list.getByRole('region', { name: '最近作品' })).toContainText('另一件作品')
  const heights = () => list.locator('.is-space > button, .is-new, .is-find, button.is-row, .is-me').evaluateAll(nodes => nodes.map(node => {
    const box = (node.querySelector(':scope > b, :scope > svg') ?? node).getBoundingClientRect()
    return Math.round(box.y + box.height / 2)
  }))
  await expect.poll(() => width(page)).toBe(264)
  // Space, new work, search, mentions, four rows of the work, connections, assistants and members.
  await expect.poll(async () => (await heights()).length).toBe(11)
  const opened = await heights()

  await button(page, '收起侧边栏').click()
  await expect.poll(() => width(page)).toBe(56)
  await expect.poll(heights).toEqual(opened)
  for (const name of ['分享', '版本', '演示', '设置', '连接器', '新建作品']) await expect(list.getByRole('button', { name, exact: true })).toBeVisible()
  await expect(list.getByRole('region', { name: '最近作品' })).toHaveCount(0)

  await page.reload()
  await saved(page)
  await expect.poll(() => width(page)).toBe(56)
  await expect.poll(heights).toEqual(opened)
  await button(page, '展开侧边栏').click()
  await expect.poll(() => width(page)).toBe(264)
  await page.reload()
  await saved(page)
  await expect.poll(() => width(page)).toBe(264)
})

test('没选过时按窗口宽度决定收起还是展开', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await account(page)
  const id = await document(page, '行程', '周六出发')
  await page.goto('/room/' + id)
  await expect.poll(() => width(page)).toBe(56)
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.reload()
  await expect.poll(() => width(page)).toBe(264)
})

test('⌘ / Ctrl + \\ 开合侧边栏，正在写字时不打进正文，光标留在原处', async ({ page }) => {
  await open(page)
  await body(page).getByText('周六出发').click()
  await page.keyboard.press('End')
  await page.keyboard.press('ControlOrMeta+\\')
  await expect.poll(() => width(page)).toBe(56)
  await page.keyboard.press('ControlOrMeta+\\')
  await expect.poll(() => width(page)).toBe(264)
  await page.keyboard.type('。')
  await expect(body(page)).toHaveText('周六出发。')
})

test('在侧边栏新建和切换项目，最近作品跟着换', async ({ page }) => {
  await account(page)
  const older = await document(page, '原项目里的清单', '一')
  const id = await open(page)
  const list = sidebar(page), recent = list.getByRole('region', { name: '最近作品' })
  const switcher = list.getByRole('button', { name: /^切换空间和项目/ })
  await expect(switcher).toHaveAccessibleName(/个人空间，我的作品$/)
  await expect(recent).toContainText('原项目里的清单')

  await switcher.click()
  await list.getByRole('button', { name: '新建项目' }).click()
  await list.getByLabel('项目名称').fill('秋游')
  await page.keyboard.press('Enter')
  await expect(switcher).toHaveAccessibleName(/秋游$/)
  await expect(recent).toHaveCount(0)
  await expect(list).toContainText('同一项目里的其他作品会列在这里。')

  // New works go to the chosen project, and this tab remembers the choice after a reload.
  await document(page, '秋游物资', '帐篷')
  await page.reload()
  await saved(page)
  await expect(switcher).toHaveAccessibleName(/秋游$/)
  await expect(recent).toContainText('秋游物资')
  await expect(recent).not.toContainText('原项目里的清单')

  await switcher.click()
  await page.keyboard.press('Escape')
  await expect(switcher).toHaveAttribute('aria-expanded', 'false')
  await switcher.click()
  await list.getByRole('button', { name: '我的作品', exact: true }).click()
  await expect(switcher).toHaveAccessibleName(/我的作品$/)
  await expect(recent).not.toContainText('秋游物资')
  await recent.getByRole('link', { name: /原项目里的清单/ }).click()
  await expect(page).toHaveURL(new RegExp('/room/' + older + '$'))
  expect(older).not.toBe(id)
})

test('按正文搜索作品，从结果打开', async ({ page }) => {
  await account(page)
  const word = '红嘴蓝鹊' + Date.now()
  const target = await document(page, '观鸟记录', '清晨在河堤看到' + word + '。')
  await open(page)
  const list = sidebar(page), search = list.getByRole('searchbox', { name: '搜索作品' }), results = list.getByRole('region', { name: '搜索结果' })
  const found = results.getByRole('link', { name: /观鸟记录/ })
  // The words are indexed a moment after saving.
  await expect(async () => {
    await search.fill('')
    await search.fill(word)
    await expect(found).toContainText(word, { timeout: 1500 })
  }).toPass()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(results).toHaveCount(0)
  await search.fill('查无此词' + Date.now())
  await expect(results).toContainText('没有找到')

  // The closed list opens from its magnifier and takes the keyboard.
  await search.press('Escape')
  await button(page, '收起侧边栏').click()
  await expect.poll(() => width(page)).toBe(56)
  await list.getByTitle('搜索作品').click()
  await expect.poll(() => width(page)).toBe(264)
  await expect(search).toBeFocused()
  await page.keyboard.type(word)
  await found.click()
  await expect(page).toHaveURL(new RegExp('/room/' + target + '$'))
  await expect(body(page)).toContainText(word)
})

test('手机上侧边栏是抽屉：Esc、点遮罩和关闭按钮都能收起', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await account(page)
  const id = await document(page, '行程', '周六出发')
  await page.goto('/room/' + id)
  await saved(page)
  const list = sidebar(page), menu = button(page, '展开 inkFlow 菜单')
  await expect(list).toHaveCount(0)
  await menu.click()
  await expect(list).toBeFocused()
  await expect(list).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)

  await menu.click()
  await expect(list).toBeVisible()
  await page.mouse.click(360, 500)
  await expect(list).toHaveCount(0)

  await menu.click()
  await button(page, '收起侧边栏').click()
  await expect(list).toHaveCount(0)

  // A row closes the drawer and opens its panel, and closing the panel returns to the menu button.
  await menu.click()
  await list.getByRole('button', { name: '版本', exact: true }).click()
  await expect(list).toHaveCount(0)
  const panel = page.getByRole('dialog', { name: '版本' })
  await expect(panel).toBeVisible()
  await button(page, '关闭面板').click()
  await expect(panel).toHaveCount(0)
  await expect(menu).toBeFocused()
})

test('关闭面板后，键盘焦点回到打开它的按钮', async ({ page }) => {
  await open(page)
  const list = sidebar(page)
  const triggers = [
    ...['提到我的', '分享', '版本', '设置', '连接器', '连接 AI 助手'].map(name => list.getByRole('button', { name, exact: true })),
    list.getByRole('button', { name: members }),
    button(page, '查看评论'), button(page, '邀请协作'), button(page, '发布'),
  ]
  for (const trigger of triggers) {
    await trigger.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await button(page, '关闭面板').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(trigger).toBeFocused()
  }
})

test('凭链接进来、没有账号的访客看不到空间，看过面板、改过昵称也不会因此有账号', async ({ page, peer }) => {
  const id = await open(page)
  const url = await invite(page, id, 'edit')
  const session = () => peer.request.get('/api/session').then(response => response.status())
  const asked = peer.waitForResponse(response => new URL(response.url()).pathname === '/api/session' && response.request().method() === 'GET')
  await peer.goto(url)
  expect((await asked).status()).toBe(403)
  await saved(peer)
  const list = sidebar(peer)
  await expect(list.getByRole('button', { name: '分享', exact: true })).toBeVisible()
  await expect(list.getByRole('button', { name: /^切换空间和项目/ })).toHaveCount(0)
  await expect(list.getByRole('searchbox')).toHaveCount(0)
  for (const name of ['提到我的', '连接器', '连接 AI 助手', members]) await expect(list.getByRole('button', { name, exact: true })).toHaveCount(0)

  await button(peer, '可编辑').click()
  await peer.getByLabel('我的昵称').fill('阿远')
  await button(peer, '更新昵称').click()
  await expect(peer.getByRole('list', { name: '能打开这件作品的人' }).getByRole('listitem').filter({ hasText: '阿远' })).toContainText('你')
  await list.getByRole('button', { name: '版本', exact: true }).click()
  await expect(peer.getByRole('dialog', { name: '版本' })).toBeVisible()
  await peer.reload()
  await saved(peer)
  await expect(list.getByRole('button', { name: /^切换空间和项目/ })).toHaveCount(0)
  expect(await session()).toBe(403)
})

test('成员面板列出能打开作品的人：空间成员带权限和在线状态，链接访客另列', async ({ page, peer, browser }) => {
  const owner = await account(page)
  const { code } = await (await page.request.post('/api/workspaces/' + owner.workspaces[0].id + '/invitations', { data: { role: 'comment' } })).json()
  await account(peer, '陈晨')
  expect((await peer.request.post('/api/session/join', { data: { code } })).ok()).toBe(true)
  const id = await open(page)
  await button(page, '邀请协作').click()
  const rows = page.getByRole('list', { name: '能打开这件作品的人' }).getByRole('listitem')
  const me = rows.filter({ hasText: '小林' }), member = rows.filter({ hasText: '陈晨' })
  await expect(rows).toHaveCount(2)
  await expect(me).toContainText('所有者')
  await expect(me).toContainText('你')
  await expect(member).toContainText('可评论')
  await expect(member).toContainText('不在线')

  await peer.goto('/room/' + id)
  await expect(member).toContainText('在线')
  await expect(member).not.toContainText('不在线')
  const guest = await browser.newContext()
  try {
    await guest.addInitScript(() => localStorage.setItem('inkflow.author', '阿远'))
    const visitor = await guest.newPage()
    await visitor.goto(await invite(page, id, 'edit'))
    await saved(visitor)
    await expect(rows).toHaveCount(3)
    await expect(rows.filter({ hasText: '阿远' })).toContainText('通过链接')
  } finally { await guest.close() }
  await expect(rows).toHaveCount(2)
  await peer.close()
  await expect(member).toContainText('不在线')
  await button(page, '管理空间成员').click()
  await expect(page.getByRole('dialog', { name: '空间成员' }).getByLabel('陈晨的权限')).toHaveValue('comment')
})

test('文档里点头像跟着看，自己滚动、按键、点正文或再点一次就停', async ({ page, peer }) => {
  const id = await open(page, ...Array.from({ length: 60 }, (_, index) => '第 ' + (index + 1) + ' 段'))
  await peer.addInitScript(() => localStorage.setItem('inkflow.author', '阿远'))
  await peer.goto(await invite(page, id, 'edit'))
  await saved(peer)
  const paragraph = (of: Page, number: number) => body(of).locator('p').nth(number - 1)
  const face = button(page, '查看 阿远 的位置'), caption = page.getByRole('status').filter({ hasText: '正在跟着阿远看' })
  const scrolled = () => page.locator('.ink-page').evaluate(node => Math.round(node.scrollTop))
  const caretAt = (number: number) => expect(paragraph(page, number).locator('.collaboration-carets__caret')).toBeAttached()

  await paragraph(peer, 60).click()
  await caretAt(60)
  await expect(paragraph(page, 60)).not.toBeInViewport()
  await face.click()
  await expect(face).toHaveAttribute('aria-pressed', 'true')
  await expect(caption).toBeVisible()
  await expect(paragraph(page, 60)).toBeInViewport()
  await paragraph(peer, 1).click()
  await expect(paragraph(page, 1)).toBeInViewport()

  await page.locator('.ink-page').hover()
  await page.mouse.wheel(0, 300)
  await expect(face).toHaveAttribute('aria-pressed', 'false')
  await expect(caption).toHaveCount(0)
  await expect.poll(scrolled).toBeGreaterThan(200)
  const stopped = await scrolled()
  await paragraph(peer, 60).click()
  await caretAt(60)
  // Following would have moved the page 160ms after the caret arrived.
  await page.waitForTimeout(700)
  expect(await scrolled()).toBe(stopped)

  await face.click()
  await expect(paragraph(page, 60)).toBeInViewport()
  await page.keyboard.press('Shift')
  await expect(face).toHaveAttribute('aria-pressed', 'false')
  await face.click()
  await expect(face).toHaveAttribute('aria-pressed', 'true')
  await paragraph(page, 60).click()
  await expect(face).toHaveAttribute('aria-pressed', 'false')
  await face.click()
  await expect(face).toHaveAttribute('aria-pressed', 'true')
  await face.click()
  await expect(face).toHaveAttribute('aria-pressed', 'false')
})
