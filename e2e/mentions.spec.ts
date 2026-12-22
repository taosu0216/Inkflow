import { expect, test as base, type Page } from '@playwright/test'
import { dayText, shift, showDay } from '../web/native/doc/days'
import { members, sidebar } from './side'

/** Someone else in the same space, on their own computer. */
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
const menu = (page: Page, name = '插入内容') => page.getByRole('listbox', { name, exact: true })
const chosen = (page: Page, name = '插入内容') => menu(page, name).getByRole('option', { selected: true })
type Run = { text?: string; date?: string; mention?: { name: string; id?: string }; marks?: unknown }
const runs = async (page: Page, id: string): Promise<Run[]> => {
  const { composition } = await (await page.request.get('/api/rooms/' + id + '/composition')).json()
  return composition.blocks.flatMap((block: { text?: string | Run[] }) => typeof block.text === 'string' ? [{ text: block.text }] : block.text ?? [])
}
const dates = async (page: Page, id: string) => (await runs(page, id)).flatMap(run => run.date ?? [])

async function document(page: Page, title: string, ...paragraphs: string[]) {
  const response = await page.request.post('/api/compose', { data: { kind: 'document', title, blocks: paragraphs.map(text => ({ type: 'paragraph', text })) } })
  expect(response.ok(), await response.text()).toBe(true)
  return (await response.json()).id as string
}
/** 小林 opens a document of her own space, with the caret at the end of its last line. */
async function open(page: Page, title = '周会', ...paragraphs: string[]) {
  expect((await page.request.post('/api/session', { data: { name: '小林' } })).ok()).toBe(true)
  const id = await document(page, title, ...paragraphs.length ? paragraphs : [''])
  await page.goto('/room/' + id)
  await saved(page)
  // Comments and notices carry the account's name once the list has loaded it.
  await expect(sidebar(page).getByRole('button', { name: members })).toHaveAccessibleName('空间成员，你是 小林')
  await body(page).locator('p').last().click()
  await page.keyboard.press('End')
  return id
}
async function join(page: Page, peer: Page) {
  const { workspaces } = await (await page.request.post('/api/session', { data: { name: '小林' } })).json()
  const { code } = await (await page.request.post('/api/workspaces/' + workspaces[0].id + '/invitations', { data: { role: 'edit' } })).json()
  expect((await peer.request.post('/api/session', { data: { name: '陈晨' } })).ok()).toBe(true)
  expect((await peer.request.post('/api/session/join', { data: { code } })).ok()).toBe(true)
  await peer.goto('/new')
  await expect(sidebar(peer).getByRole('button', { name: members })).toBeVisible()
}
const notices = (page: Page) => sidebar(page).getByRole('button', { name: '提到我的', exact: true })
/** Notices are written a moment after saving, and the list reads them when it loads. */
const told = (page: Page) => expect(async () => {
  await page.reload()
  await expect(notices(page)).toContainText('1', { timeout: 1500 })
}).toPass()

/** The unread notice leads to the work, and opening the work reads it. */
async function read(peer: Page, id: string, excerpt: string) {
  await notices(peer).click()
  const panel = peer.getByRole('dialog', { name: '提到我的' })
  const item = panel.getByRole('link', { name: /小林 在《周会》提到你/ })
  await expect(item).toContainText(excerpt)
  await expect(item).toHaveAttribute('data-fresh', 'true')
  await item.click()
  await expect(peer).toHaveURL(new RegExp('/room/' + id + '$'))
  await saved(peer)
  await expect(notices(peer)).not.toContainText('1')
  await notices(peer).click()
  await expect(item).toBeVisible()
  await expect(item).not.toHaveAttribute('data-fresh', 'true')
}

test('正文里 @ 成员，对方在「提到我的」看到，打开作品后未读消失', async ({ page, peer }) => {
  await join(page, peer)
  const id = await open(page)
  await expect(notices(peer)).not.toContainText('1')
  await page.keyboard.type('请 @陈')
  await expect(chosen(page, '提到')).toContainText('陈晨')
  await page.keyboard.press('Enter')
  await expect(menu(page, '提到')).toHaveCount(0)
  await expect(body(page).locator('.ink-mention')).toHaveText('@陈晨')
  await page.keyboard.type('准备材料')
  await saved(page)
  expect((await runs(page, id)).find(run => run.mention)?.mention).toMatchObject({ name: '陈晨' })
  await told(peer)
  await read(peer, id, '请 @陈晨')
  await expect(body(peer).locator('.ink-mention')).toHaveText('@陈晨')
})

test('评论里 @ 成员同样会提醒', async ({ page, peer }) => {
  await join(page, peer)
  const id = await open(page, '周会', '周六集合')
  await button(page, '查看评论').click()
  const entry = page.getByLabel('评论内容')
  await entry.fill('@陈')
  await button(page, '@陈晨').click()
  await expect(entry).toHaveValue('@陈晨 ')
  await entry.pressSequentially('看一下集合时间')
  await button(page, '发送').click()
  await expect(page.getByRole('article')).toContainText('看一下集合时间')
  await told(peer)
  await read(peer, id, '看一下集合时间')
})

test('插入日期后在日历里改日期', async ({ page }) => {
  const id = await open(page)
  const today = new Date(), monday = shift(today, 7 - (today.getDay() + 6) % 7), tuesday = shift(monday, 1)
  const chip = (date: Date) => button(page, showDay(dayText(date)) + '，点击更改')
  const calendar = page.getByRole('dialog', { name: '选择日期' })
  await page.keyboard.type('出发 /riqi')
  await expect(chosen(page)).toContainText('日期')
  await page.keyboard.press('Enter')
  // Today is only a guess, so the calendar opens at once.
  await expect(calendar).toBeVisible()
  await calendar.getByRole('button', { name: '下周一', exact: true }).click()
  await expect(calendar).toHaveCount(0)
  await expect(chip(monday)).toBeVisible()
  await saved(page)
  await expect.poll(() => dates(page, id)).toEqual([dayText(monday)])

  // The keyboard moves through the days, Enter picks and Escape leaves the date alone.
  await chip(monday).click()
  await expect(calendar.getByRole('button', { name: showDay(dayText(monday)), exact: true })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(chip(tuesday)).toBeVisible()
  await expect.poll(() => dates(page, id)).toEqual([dayText(tuesday)])
  await chip(tuesday).click()
  await calendar.getByRole('button', { name: '下个月', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(calendar).toHaveCount(0)
  await expect(chip(tuesday)).toBeVisible()

  await chip(tuesday).click()
  await calendar.getByRole('button', { name: '下个月', exact: true }).click()
  const later = new Date(tuesday.getFullYear(), tuesday.getMonth() + 1, 15)
  await calendar.getByRole('button', { name: showDay(dayText(later)), exact: true }).click()
  await expect(chip(later)).toBeVisible()
  await expect.poll(() => dates(page, id)).toEqual([dayText(later)])
  // Words that mean a day insert it directly.
  await body(page).locator('p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' /mingtian')
  await page.keyboard.press('Enter')
  await expect(chip(shift(today, 1))).toBeVisible()
  await expect(calendar).toHaveCount(0)
})

test('用键盘操作 / 菜单和 @ 菜单', async ({ page }) => {
  await open(page)
  await page.keyboard.type('/')
  const options = menu(page).getByRole('option')
  await expect(options.first()).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(options.last()).toHaveAttribute('aria-selected', 'true')
  await expect(options.last()).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(menu(page)).toHaveCount(0)
  await expect(body(page)).toHaveText('/')

  await page.keyboard.press('Backspace')
  await page.keyboard.type('/bt2')
  await expect(chosen(page)).toContainText('标题 2')
  await page.keyboard.press('Enter')
  await page.keyboard.type('分工')
  await expect(body(page).getByRole('heading', { level: 2 })).toHaveText('分工')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/daiban')
  await page.keyboard.press('Tab')
  await expect(menu(page)).toHaveCount(0)
  await page.keyboard.type('订车 @')
  const people = menu(page, '提到')
  await expect(people.getByRole('option').first()).toContainText('小林')
  await page.keyboard.press('ArrowDown')
  await expect(chosen(page, '提到')).toContainText('AI 助手')
  await page.keyboard.press('Enter')
  await expect(body(page).getByRole('listitem').locator('.ink-mention')).toHaveText(/AI 助手/)
  await expect(body(page).getByRole('checkbox')).toHaveCount(1)

  // An address is not a mention, and the Chinese slash opens the menu at the start of a line.
  await page.keyboard.type('a@')
  await expect(menu(page, '提到')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('、')
  await expect(menu(page)).toBeVisible()
})

test('@ 另一件作品插入它的链接', async ({ page }) => {
  expect((await page.request.post('/api/session', { data: { name: '小林' } })).ok()).toBe(true)
  const title = '季度预算' + Date.now()
  const target = await document(page, title, '交通和住宿')
  const id = await open(page)
  await page.keyboard.type('见 @季度预算')
  const option = menu(page, '提到').getByRole('option', { name: new RegExp(title) })
  await expect(option).toBeVisible()
  await expect(menu(page, '提到').getByText('作品', { exact: true })).toBeVisible()
  await option.click()
  const link = body(page).getByRole('link', { name: '《' + title + '》' })
  const href = new URL('/room/' + target, page.url()).href
  await expect(link).toHaveAttribute('href', href)
  await saved(page)
  await expect.poll(async () => JSON.stringify(await runs(page, id))).toContain(href)
  await page.reload()
  await expect(link).toHaveAttribute('href', href)
})
