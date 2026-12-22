import { expect, test } from '@playwright/test'

test('文档链接区分网址和邮箱，下载草稿再导入后读者仍能看到邮件链接', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const editor = page.getByRole('textbox', { name: '文档正文' })
  const link = editor.getByRole('link', { name: '联系我们' })
  const saved = page.getByTitle('已保存', { exact: true })

  await page.goto('/new')
  await button('新建作品').click()
  await button('文档').click()
  await page.getByLabel('作品名称').fill('联系卡片')
  await button('创建并打开').click()
  await page.waitForURL(/\/room\//)
  const source = page.url()
  await expect(saved).toBeVisible()
  await editor.click()
  await page.keyboard.insertText('联系我们')

  const email = 'help+team@example.org'
  const mailto = 'mailto:' + email
  const withSubject = 'mailto:desk@example.org?subject=Hello'
  for (const [input, href] of [
    ['example.org/team/@guide.test', 'https://example.org/team/@guide.test'],
    [withSubject, withSubject],
    [email, mailto],
  ]) {
    await expect(editor).toBeFocused()
    await page.keyboard.press('ControlOrMeta+a')
    await button('链接').click()
    await page.getByLabel('链接地址').fill(input)
    await button('确定').click()
    await expect(link).toHaveAttribute('href', href)
  }

  await expect(editor).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await button('链接').click()
  await page.getByLabel('链接地址').fill(' help@example.org ')
  await button('确定').click()
  await expect(editor.getByRole('link', { name: 'help@example.org', exact: true }))
    .toHaveAttribute('href', 'mailto:help@example.org')

  await expect(saved).toBeVisible()
  await page.reload()
  await expect(link).toHaveAttribute('href', mailto)
  await button('展开 inkFlow 菜单').click()
  await button('设置').click()
  const download = page.waitForEvent('download')
  await button('下载草稿').click()
  const file = await (await download).path()
  await button('关闭面板').click()
  await button('展开 inkFlow 菜单').click()
  await button('新建作品').click()
  await page.getByLabel('导入 inkFlow 草稿').setInputFiles(file)
  await expect(page.getByLabel('作品名称')).toHaveValue('联系卡片')
  await button('创建并打开').click()
  await page.waitForURL(url => url.href !== source && url.pathname.startsWith('/room/'))
  await expect(link).toHaveAttribute('href', mailto)
  await button('展开 inkFlow 菜单').click()
  await button('演示').click()
  const reader = page.getByRole('document', { name: '文档正文' })
  await expect(reader.getByRole('link', { name: '联系我们' })).toHaveAttribute('href', mailto)
})
