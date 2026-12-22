import { test, expect } from '@playwright/test'

test('第一次来的人看到介绍，点一下就能写，回来能找到刚才的作品', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('同时做一件作品')
  await expect(page.getByRole('heading', { name: '接着写' })).toBeHidden()
  // Looking at the page must not create an account.
  expect(await page.context().cookies()).toEqual([])
  await page.getByRole('link', { name: '写文档' }).click()
  await page.waitForURL(/\/room\//)
  await page.getByRole('textbox', { name: '文档正文' }).click()
  await page.keyboard.insertText('第一行')
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  await page.goto('/')
  await page.getByRole('link', { name: /未命名文档/ }).click()
  await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText('第一行')
  await page.goto('/')
  await page.getByRole('link', { name: '我的作品' }).click()
  await expect(page.getByLabel('当前空间与项目')).toBeVisible()
  expect(errors).toEqual([])
})

test('白板和网页也能直接新建，断网时说明原因，恢复后可以再点', async ({ page, context }) => {
  for (const [name, place] of [['画白板', '画布'], ['做网页', '写下标题']]) {
    await page.goto('/')
    if (name === '做网页') {
      await context.setOffline(true)
      await page.locator('.quick').getByRole('link', { name }).click()
      await expect(page.getByRole('alert')).toContainText('检查网络')
      await context.setOffline(false)
    }
    await page.locator('.quick').getByRole('link', { name }).click()
    await page.waitForURL(/\/room\//)
    if (place === '画布') await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
    else await expect(page.frameLocator('iframe').first().getByRole('heading', { name: place })).toBeVisible()
  }
})

test('手机上首页没有横向滚动，登录链接不会先闪出首页', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await expect(page.getByRole('link', { name: '开始创作' }).first()).toBeInViewport()
  await page.goto('/?a#agent=BBBB-BBBB')
  await expect(page.getByRole('heading', { name: '这次登录已失效' })).toBeVisible()
  await expect(page.getByRole('link', { name: '写文档' })).toHaveCount(0)
})
