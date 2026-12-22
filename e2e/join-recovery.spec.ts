import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function account(page: Page, name: string) {
  const response = await page.request.post('/api/session', { data: { name } })
  expect(response.ok()).toBeTruthy()
  return response.json()
}

async function members(page: Page) {
  await page.goto('/new')
  await button(page, '展开 inkFlow 菜单').click()
  await button(page, '空间与项目').click()
  await button(page, '成员').click()
}

async function retry(page: Page) {
  const alert = page.getByRole('alert')
  await expect(alert).toBeVisible()
  expect(await alert.innerText()).not.toContain('失效')
  await button(page, '重试').click()
}

test('团队邀请遇到断网或服务中断时可以重试，加入团队保留原账户和个人空间', async ({ page, browser }) => {
  const owner = await account(page, '邀请者')
  await members(page)
  await page.getByLabel('邀请权限').selectOption('read')
  await button(page, '生成团队邀请').click()
  const invite = await page.getByLabel(/团队邀请链接/).inputValue()
  const guest = await browser.newPage()
  try {
    const original = await account(guest, '受邀者')
    await guest.goto(invite)
    await guest.route('**/api/session', route => route.abort(), { times: 1 })
    await guest.route('**/api/session/join', route => route.fulfill({ status: 503 }), { times: 1 })
    await button(guest, '接受邀请').click()
    await retry(guest)
    await retry(guest)
    await expect(guest.getByLabel('当前空间与项目')).toBeVisible()
    const joined = await (await guest.request.get('/api/session')).json()
    expect(joined.user.id).toBe(original.user.id)
    expect(joined.activeProject).toBe(owner.activeProject)
    expect(joined.workspaces).toContainEqual(expect.objectContaining({ id: original.workspaces[0].id }))
    await guest.goto(invite)
    await button(guest, '接受邀请').click()
    await expect(guest.getByRole('alert')).toContainText('失效')
    await expect(button(guest, '重试')).toHaveCount(0)
  } finally { await guest.close() }
})

test('个人登录链接遇到断网时不切换账户，用户重试后切换，已用链接失效', async ({ page, browser }) => {
  const owner = await account(page, '原设备')
  await members(page)
  await page.getByText('在另一台设备登录').click()
  await button(page, '生成登录链接').click()
  const link = await page.getByLabel(/个人登录链接/).inputValue()
  const device = await browser.newPage()
  try {
    const original = await account(device, '新设备')
    await device.goto(link)
    await device.route('**/api/session/transfer', route => route.abort(), { times: 1 })
    await button(device, '切换账户').click()
    await expect(device.getByRole('alert')).toBeVisible()
    const current = async () => (await (await device.request.get('/api/session')).json()).user.id
    expect(await current()).toBe(original.user.id)
    await retry(device)
    await expect(device.getByLabel('当前空间与项目')).toBeVisible()
    expect(await current()).toBe(owner.user.id)
    await device.goto(link)
    await button(device, '切换账户').click()
    await expect(device.getByRole('alert')).toContainText('失效')
    await expect(button(device, '重试')).toHaveCount(0)
  } finally { await device.close() }
})
