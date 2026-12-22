import { expect, test as base, type Locator, type Page } from '@playwright/test'

const test = base.extend<{ reader: Page }>({
  reader: async ({ browser }, use) => {
    const page = await browser.newPage()
    try {
      await use(page)
    } finally {
      await page.close()
    }
  },
})
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const pin = (page: Page) => button(page, '查看位置 1')
const saved = (page: Page) => expect(page.getByTitle('已保存', { exact: true })).toBeVisible()

async function open(page: Page, reader: Page, draft: object) {
  await Promise.all([page, reader].map((p) => p.setViewportSize({ width: 1376, height: 890 })))
  expect((await page.request.post('/api/session', { data: {} })).ok()).toBe(true)
  const response = await page.request.post('/api/compose', { data: { ...draft, title: '换书会' } })
  expect(response.ok()).toBe(true)
  const { id } = await response.json()
  const invite = await page.request.post('/api/rooms/' + id + '/invite', { data: { access: 'comment' } })
  const { key } = await invite.json()
  await Promise.all([page.goto('/room/' + id), reader.goto('/room/' + id + '#edit=' + key)])
  await saved(page)
  return '/api/rooms/' + id
}

async function comments(page: Page) {
  await button(page, '查看评论').click()
  await expect(page.getByLabel('评论内容')).toBeVisible()
}

async function annotate(page: Page, x: number, y: number) {
  await comments(page)
  await button(page, '标记位置').click()
  await page.mouse.click(x, y)
  await page.getByLabel('评论内容').fill('请检查换书时间')
  await button(page, '发送').click()
  await expect(page.getByText('请检查换书时间', { exact: true })).toBeVisible()
}

async function center(target: Locator) {
  return target.evaluate(node => {
    const box = node.getBoundingClientRect()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  })
}

async function distanceToPin(page: Page, target: Locator) {
  const [comment, subject] = await Promise.all([pin(page).boundingBox(), target.boundingBox()])
  if (!comment || !subject) return Infinity
  return Math.hypot(
    comment.x + comment.width / 2 - subject.x - subject.width / 2,
    comment.y + comment.height / 2 - subject.y - subject.height / 2,
  )
}

test('只可评论的同伴标注待办事项，插入新段落和换行后能从手机跳回原文', async ({ page, reader }) => {
  await open(page, reader, {
    kind: 'document',
    blocks: [
      { type: 'paragraph', text: '周末书摊' },
      { type: 'task', text: '整理书架' },
      { type: 'task', text: '清点库存' },
      ...Array.from({ length: 25 }, (_, i) => ({ type: 'paragraph', text: '展台 ' + i })),
    ],
  })
  const task = (p: Page) => p.getByRole('listitem').filter({ hasText: '清点库存' }).getByRole('paragraph')
  await expect(task(reader)).toBeVisible()
  const where = (await task(reader).boundingBox())!
  await annotate(reader, where.x - 17, where.y + where.height / 2)
  await page.getByText('周末书摊', { exact: true }).click()
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('清点库存，写下换书规则和参与说明，提醒大家在换书前登记图书。')
  }
  await saved(page)
  await comments(page)
  await expect(pin(page)).toBeVisible()
  const deviation = async () => {
    const subject = await task(page).boundingBox()
    if (!subject || !(await pin(page).isVisible())) return Infinity
    return Math.abs((await center(pin(page))).y - subject.y - subject.height / 2)
  }
  await expect.poll(deviation).toBeLessThan(12)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.locator('.ink-page').evaluate((node) => (node.scrollTop = node.scrollHeight))
  await expect(pin(page)).not.toBeInViewport()
  await button(page, '位置 1').click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(button(page, '返回评论')).toBeVisible()
  await expect(pin(page)).toBeInViewport()
  await expect.poll(deviation).toBeLessThan(12)
  await pin(page).click()
  await expect(button(page, '回复')).toBeVisible()
  await button(page, '关闭面板').click()
  await task(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('今日换书结束')
  await saved(page)
  await comments(page)
  await expect(page.getByText('原内容已删除或替换')).toBeVisible()
  await expect(pin(page)).toHaveCount(0)
})

test('跨窗口的便签评论跟随移动、缩放和删除', async ({ page, reader }) => {
  await open(page, reader, {
    kind: 'board',
    shapes: [
      { id: 'one', type: 'note', x: 100, y: 100, text: '收书处' },
      { id: 'two', type: 'note', x: 580, y: 180, text: '换书处' },
    ],
  })
  const target = (p: Page) => p.locator('[data-shape="one"]')
  await expect(target(reader)).toBeVisible()
  const start = await center(target(reader))
  await annotate(reader, start.x, start.y)
  const original = await center(target(page))
  await page.mouse.move(original.x, original.y)
  await page.mouse.down()
  await page.mouse.move(original.x + 140, original.y + 100, { steps: 5 })
  await page.mouse.up()
  await saved(page)
  await expect.poll(async () => (await center(target(reader))).x).toBeGreaterThan(start.x + 30)
  await expect.poll(() => distanceToPin(reader, target(reader))).toBeLessThan(3)
  await button(reader, '放大').click()
  await expect(button(reader, '实际大小')).toHaveText('120%')
  await expect.poll(() => distanceToPin(reader, target(reader))).toBeLessThan(3)
  const corner = await center(page.locator('[data-resize]'))
  await page.mouse.move(corner.x, corner.y)
  await page.mouse.down()
  await page.mouse.move(corner.x + 80, corner.y + 40, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await target(reader).boundingBox())?.width ?? 0).toBeGreaterThan(260)
  await expect.poll(() => distanceToPin(reader, target(reader))).toBeLessThan(3)
  await button(page, '删除').click()
  await expect(target(reader)).toHaveCount(0)
  await expect(reader.getByText('原内容已删除或替换')).toBeVisible()
  await expect(pin(reader)).toHaveCount(0)
})

test('同一段落出现重复词，前面又插入一段相似内容时能找到原词', async ({ page, reader }) => {
  await open(page, reader, {
    kind: 'document',
    blocks: [{ type: 'paragraph', text: '周六十三时集合，改成周日十三时集合。' }],
  })
  const word = async (p: Page) =>
    p
      .getByRole('paragraph')
      .filter({ hasText: '改成' })
      .evaluate((node) => {
        const range = document.createRange()
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
        for (let item = walker.nextNode(); item; item = walker.nextNode()) {
          const index = (item.nodeValue || '').lastIndexOf('十三时')
          if (index < 0) continue
          range.setStart(item, index + 1)
          range.setEnd(item, index + 2)
        }
        const box = range.getBoundingClientRect()
        return { x: box.right, y: box.y + box.height / 2 }
      })
  const point = await word(reader)
  await annotate(reader, point.x, point.y)
  const first = (await page.getByText('周六十三时集合', { exact: false }).boundingBox())!
  await page.mouse.click(first.x + 2, first.y + first.height / 2)
  await page.keyboard.insertText('上周日十三时集合，记得携带书本，带好纸袋，先来签到。')
  await expect(page.getByRole('textbox', { name: '文档正文' })).toHaveText(/^上周日十三时集合/)
  await saved(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await comments(page)
  await button(page, '位置 1').click()
  await expect
    .poll(async () => {
      const [position, subject] = await Promise.all([center(pin(page)), word(page)])
      return Math.hypot(position.x - subject.x, position.y - subject.y)
    })
    .toBeLessThan(12)
  await page.keyboard.press('Escape')
  await expect(button(page, '回复')).toBeVisible()
})

test('交互块上的标记随正文移动，重新生成同一份文档后不再指向旧位置', async ({ page, reader }) => {
  const path = await open(page, reader, {
    kind: 'document',
    blocks: [
      { type: 'paragraph', text: '参加换书会' },
      { type: 'embed', html: '<button>登记</button>', height: 160 },
    ],
  })
  const frame = (p: Page) => p.locator('.ink-embed iframe')
  await expect(frame(reader)).toBeVisible()
  const point = await center(frame(reader))
  await annotate(reader, point.x, point.y)
  await page.getByText('参加换书会').click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('请先填写姓名')
  await saved(page)
  await comments(page)
  await expect.poll(() => distanceToPin(page, frame(page))).toBeLessThan(3)
  const url = path + '/composition'
  const data = await (await page.request.get(url)).json()
  expect((await page.request.put(url, { data })).ok()).toBe(true)
  await page.reload()
  await expect(frame(page)).toBeVisible()
  await comments(page)
  await expect(page.getByText('原内容已删除或替换')).toBeVisible()
  await expect(pin(page)).toHaveCount(0)
})

test('两人平移白板后，空白处的评论仍在便签左侧，手机能从屏幕外跳转', async ({ page, reader }) => {
  await open(page, reader, { kind: 'board', shapes: [{ id: 'note', type: 'note', x: -75, y: 80, text: '换书区' }] })
  const note = (p: Page) => p.locator('[data-shape="note"]')
  await expect(note(reader)).toBeVisible()
  const start = await center(note(reader))
  const area = (await reader.locator('main.if-surface').boundingBox())!
  await reader.mouse.move(area.x + 200, area.y + 330)
  await reader.mouse.down()
  await reader.mouse.move(area.x + 350, area.y + 410, { steps: 4 })
  await reader.mouse.up()
  await expect.poll(async () => (await center(note(reader))).x).toBeCloseTo(start.x + 150, 0)
  const position = await center(note(reader))
  await annotate(reader, position.x - 270, position.y)
  await comments(page)
  await expect(pin(page)).toBeVisible()
  const delta = async () => {
    const [marker, subject] = await Promise.all([center(pin(page)), center(note(page))])
    return Math.hypot(marker.x + 270 - subject.x, marker.y - subject.y)
  }
  await expect.poll(delta).toBeLessThan(3)
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(pin(page)).not.toBeInViewport()
  await button(page, '位置 1').click()
  await expect(pin(page)).toBeInViewport()
  await expect.poll(delta).toBeLessThan(3)
  await pin(page).click({ trial: true })
  await button(page, '实际大小').click({ trial: true })
  await button(page, '返回评论').click()
  await expect(button(page, '回复')).toBeVisible()
})
