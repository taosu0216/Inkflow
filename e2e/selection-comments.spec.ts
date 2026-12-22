import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const line = '周六在西门集合，周日在西门集合。'

async function setup(page: Page, paragraphs = [line]) {
  await page.request.post('/api/session', { data: {} })
  const created = await page.request.post('/api/compose', {
    data: { title: '集合时间', kind: 'document', blocks: paragraphs.map(text => ({ type: 'paragraph', text })) },
  })
  const { id } = await created.json()
  await page.goto('/room/' + id)
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  return id
}

async function lastWord(paragraph: Locator, text: string, select = true) {
  return paragraph.evaluate((node, { text, select }) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let part = walker.nextNode(); part; part = walker.nextNode()) {
      const start = part.textContent!.lastIndexOf(text)
      if (start === -1) continue
      range.setStart(part, start)
      range.setEnd(part, start + text.length)
    }
    if (select) {
      getSelection()!.removeAllRanges()
      getSelection()!.addRange(range)
    }
    const rect = range.getBoundingClientRect()
    return { left: rect.left, right: rect.right, middle: (rect.top + rect.bottom) / 2 }
  }, { text, select })
}

test('评论者选中同名地点并留言，作者插入文字后仍能找到对应的那一处', async ({ page, browser }) => {
  const id = await setup(page)
  const peer = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  try {
    const invitation = await page.request.post('/api/rooms/' + id + '/invite', { data: { access: 'comment' } })
    await peer.goto('/room/' + id + '#edit=' + (await invitation.json()).key)
    const paragraph = peer.getByRole('document', { name: '文档正文' }).getByRole('paragraph')
    await expect(paragraph).toHaveText(line)
    await lastWord(paragraph, '西门')
    await button(peer, '评论选中文字').tap()
    await expect(peer.getByLabel('评论内容')).toBeFocused()
    await expect(peer.getByRole('blockquote')).toHaveText('西门')
    await peer.getByLabel('评论内容').fill('第二天改到北门吗？')
    await button(peer, '发送').click()
    await expect(peer.getByRole('article')).toContainText('第二天改到北门吗？')

    const editor = page.getByRole('textbox', { name: '文档正文' })
    const target = editor.getByRole('paragraph')
    await target.click({ position: { x: 1, y: 10 } })
    await page.keyboard.insertText('上周也在西门集合。')
    await expect(editor).toContainText('上周也在西门集合。' + line)
    await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
    await page.reload()
    await button(page, '展开 inkFlow 菜单').click()
    await button(page, '评论').click()
    await expect(page.getByRole('article').getByRole('blockquote')).toHaveText('西门')
    await button(page, '查看原文').click()
    const word = await lastWord(target, '西门', false)
    const pin = (await button(page, '查看位置 1').boundingBox())!
    expect(pin.x + pin.width / 2).toBeGreaterThanOrEqual(word.left - 1)
    expect(pin.x + pin.width / 2).toBeLessThanOrEqual(word.right + 1)
    expect(Math.abs(pin.y + pin.height / 2 - word.middle)).toBeLessThan(8)
    await button(page, '返回评论').click()
    await button(page, '关闭面板').click()
    await page.mouse.move(word.left + 1, word.middle)
    await page.mouse.down()
    await page.mouse.move(word.right - 1, word.middle, { steps: 5 })
    await page.mouse.up()
    await expect(button(page, '评论选中文字')).toBeVisible()
    await page.keyboard.press('Backspace')
    await expect(target).toHaveText('上周也在西门集合。周六在西门集合，周日在集合。')
    await button(page, '查看评论').click()
    await expect(page.getByText('原内容已删除或替换')).toBeVisible()
    await expect(page.getByRole('article').getByRole('blockquote')).toHaveText('西门')
  } finally {
    await peer.close()
  }
})

test('写评论时改选文字保留草稿，叉号关闭评论框，面板里可发送普通留言', async ({ page }) => {
  await setup(page)
  const paragraph = page.getByRole('textbox', { name: '文档正文' }).getByRole('paragraph')
  await paragraph.click()
  await lastWord(paragraph, '周日')
  await page.keyboard.press('Control+Alt+m')
  const input = page.getByLabel('评论内容')
  await expect(input).toBeFocused()
  await input.fill('请确认具体时间')
  await lastWord(paragraph, '周六')
  await button(page, '评论选中文字').click()
  await expect(input).toHaveValue('请确认具体时间')
  await expect(page.getByRole('blockquote')).toHaveText('周六')
  await button(page, '关闭评论框').click()
  await expect(input).toHaveCount(0)
  await lastWord(paragraph, '周日')
  await button(page, '评论选中文字').click()
  await expect(input).toHaveValue('请确认具体时间')
  await button(page, '查看评论').click()
  await button(page, '移除引用').click()
  await input.fill('请确认具体时间')
  await button(page, '发送').click()
  await expect(page.getByRole('article')).toContainText('请确认具体时间')
  await expect(page.getByRole('blockquote')).toHaveCount(0)
  await expect(button(page, '查看位置 1')).toHaveCount(0)
})

test('没写字时点正文别处，评论框自动收起', async ({ page }) => {
  await setup(page)
  const paragraph = page.getByRole('textbox', { name: '文档正文' }).getByRole('paragraph')
  await paragraph.click()
  await lastWord(paragraph, '周日')
  await button(page, '评论选中文字').click()
  const input = page.getByLabel('评论内容')
  await expect(input).toBeFocused()
  await paragraph.click({ position: { x: 4, y: 8 } })
  await expect(input).toHaveCount(0)
})

test('跨段落引用长文只显示节选，读者能查看原文但不能评论', async ({ page, browser }) => {
  const extra = '📚 请带上想交换的书。'.repeat(26)
  const id = await setup(page, [line, extra])
  await page.getByRole('textbox', { name: '文档正文' }).getByRole('paragraph').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await button(page, '评论选中文字').click()
  const quote = page.getByRole('blockquote')
  await expect(quote).toHaveText(/^周六在西门.*📚.*…$/)
  const excerpt = await quote.textContent()
  await page.getByLabel('评论内容').fill('换书活动的两天都开放吗？')
  await button(page, '发送').click()
  await expect(page.getByRole('article')).toContainText('换书活动的两天都开放吗？')

  const reader = await browser.newPage()
  try {
    const invite = await page.request.post('/api/rooms/' + id + '/invite', { data: { access: 'read' } })
    await reader.goto('/room/' + id + '#edit=' + (await invite.json()).key)
    const first = reader.getByRole('document', { name: '文档正文' }).getByRole('paragraph').first()
    await expect(first).toHaveText(line)
    await lastWord(first, '周六')
    await reader.keyboard.press('Control+Alt+m')
    await expect(button(reader, '评论选中文字')).toHaveCount(0)
    await expect(reader.getByRole('dialog')).toHaveCount(0)
    await button(reader, '查看评论').click()
    await expect(reader.getByRole('blockquote')).toHaveText(excerpt!)
    await expect(reader.getByLabel('评论内容')).toHaveCount(0)
    await button(reader, '查看原文').click()
    await expect(button(reader, '查看位置 1')).toBeInViewport()
    await expect(first).toBeInViewport()
  } finally {
    await reader.close()
  }
})
