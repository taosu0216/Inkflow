import { test as base, expect, type Page } from '@playwright/test'

const test = base.extend<{ peer: Page }>({
  peer: async ({ browser }, use) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
    try { await use(await context.newPage()) }
    finally { await context.close() }
  },
})
test.use({ viewport: { width: 1440, height: 960 } })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const saved = (page: Page) => expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
const shape = (page: Page, id: string) => page.locator('[data-shape="' + id + '"]')
const box = async (page: Page, id: string) => (await shape(page, id).boundingBox())!
const middle = async (page: Page, id: string) => {
  const b = await box(page, id)
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

async function open(page: Page, shapes: object[], prefix = '') {
  await page.request.post('/api/session', { data: {} })
  const response = await page.request.post('/api/compose', { data: { kind: 'board', title: '搬家安排', shapes } })
  expect(response.ok()).toBe(true)
  await page.goto('/room/' + (await response.json()).id + prefix)
  await saved(page)
}
async function join(page: Page, peer: Page) {
  await button(page, '展开 inkFlow 菜单').click()
  await button(page, '成员').click()
  await button(page, '可编辑').click()
  await button(page, '生成邀请链接').click()
  await peer.goto(await page.getByLabel('编辑链接', { exact: true }).inputValue())
  await button(page, '关闭面板').click()
  await saved(peer)
}
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 })
  await page.mouse.up()
}
const cards = [
  { id: 'a', type: 'rect', x: 0, y: 0, w: 140, h: 90, text: '打包' },
  { id: 'b', type: 'diamond', x: 260, y: 10, w: 140, h: 90, text: '叫车' },
  { id: 'c', type: 'star', x: 520, y: 30, w: 140, h: 130 },
]

test('更多图形、图标和样式在刷新后保留，一次撤销只退一步', async ({ page }) => {
  await open(page, [])
  await button(page, '更多图形').click()
  await button(page, '六边形').click()
  await drag(page, { x: 400, y: 250 }, 190, 150)
  const hexagon = page.locator('[data-kind="hexagon"]')
  await button(page, '紫色').click()
  await button(page, '实色填充').click()
  await button(page, '虚线').click()
  const outline = hexagon.locator('path').first()
  await expect(outline).toHaveAttribute('fill', '#e6d8ff')
  await expect(outline).toHaveAttribute('stroke-dasharray', /\d/)
  await button(page, '撤销').click()
  await expect(outline).not.toHaveAttribute('stroke-dasharray', /\d/)
  await expect(outline).toHaveAttribute('fill', '#e6d8ff')
  await page.keyboard.press('i')
  await page.getByLabel('搜索图标').fill('火箭')
  await button(page, '插入图标 火箭').click()
  await expect(page.locator('[data-kind="icon"] svg')).toBeVisible()
  await saved(page)
  await page.reload()
  await expect(outline).toHaveAttribute('stroke', '#8664ca')
  await expect(page.locator('[data-kind="icon"] svg')).toBeVisible()
})

test('旋转、按比例缩放和拖出副本，每个动作撤销一次', async ({ page }) => {
  await open(page, cards)
  const at = await middle(page, 'a')
  await page.mouse.click(at.x, at.y)
  const knob = (await page.locator('[data-handle="turn"]').boundingBox())!
  await page.mouse.move(knob.x + knob.width / 2, knob.y + 13)
  await page.mouse.down()
  await page.keyboard.down('Shift')
  await page.mouse.move(at.x + 160, at.y + 4, { steps: 10 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(shape(page, 'a')).toHaveAttribute('transform', /rotate\(90 /)
  await button(page, '撤销').click()
  await expect(shape(page, 'a')).not.toHaveAttribute('transform', /rotate/)
  await page.keyboard.down('Alt')
  await drag(page, at, 0, 240)
  await page.keyboard.up('Alt')
  await expect(page.locator('[data-kind="rect"]')).toHaveCount(2)
  expect((await middle(page, 'a')).y).toBeCloseTo(at.y)
  await button(page, '撤销').click()
  await expect(page.locator('[data-kind="rect"]')).toHaveCount(1)
})

test('靠近邻居时对齐并显示参考线，按住 Ctrl 则自由放置', async ({ page }) => {
  await open(page, cards)
  const from = await middle(page, 'a')
  const target = await middle(page, 'b')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(target.x + 4, from.y + 220, { steps: 8 })
  await expect(page.locator('.ink-guide')).not.toHaveCount(0)
  expect((await middle(page, 'a')).x).toBeCloseTo(target.x, 0)
  await page.keyboard.down('Control')
  await page.mouse.move(target.x + 5, from.y + 220)
  await expect(page.locator('.ink-guide')).toHaveCount(0)
  expect((await middle(page, 'a')).x).toBeCloseTo(target.x + 5, 0)
  await page.mouse.up()
  await page.keyboard.up('Control')
})

test('组合后一起移动，双击进入单个图形，复制粘贴和层级快捷键可用', async ({ page }) => {
  await open(page, cards)
  const a = await middle(page, 'a'), b = await middle(page, 'b')
  await page.mouse.click(a.x, a.y)
  await page.keyboard.down('Shift')
  await page.mouse.click(b.x, b.y)
  await page.keyboard.up('Shift')
  await button(page, '顶部对齐').click()
  await expect.poll(async () => Math.abs((await middle(page, 'a')).y - (await middle(page, 'b')).y)).toBeLessThan(1)
  await page.keyboard.press('ControlOrMeta+g')
  await page.keyboard.press('Escape')
  await drag(page, a, 0, 200)
  await expect.poll(async () => (await middle(page, 'b')).y).toBeGreaterThan(b.y + 150)
  const moved = await middle(page, 'a')
  await page.mouse.dblclick(moved.x, moved.y)
  await expect(page.getByRole('textbox', { name: '编辑文字' })).toHaveCount(0)
  await expect(page.locator('[data-resize]')).toHaveCount(1)
  await page.keyboard.press(']')
  await expect(page.locator('[data-shape]').last()).toHaveAttribute('data-shape', 'a')
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.locator('[data-kind="rect"]')).toHaveCount(2)
  await page.mouse.click(moved.x, moved.y, { button: 'right' })
  await page.getByRole('menuitem', { name: /^删除/ }).click()
  await expect(page.locator('[data-kind="rect"]')).toHaveCount(1)
})

test('画框带着里面的图形移动，连线可以弯曲并写标签', async ({ page }) => {
  await open(page, [
    { id: 'f', type: 'frame', x: -60, y: -60, w: 540, h: 240, text: '上午' }, ...cards.slice(0, 2),
    { id: 'l', type: 'arrow', from: 'a', to: 'b' },
  ])
  const before = await middle(page, 'a')
  const title = (await page.getByText('上午', { exact: true }).boundingBox())!
  await drag(page, { x: title.x + 20, y: title.y + 10 }, 0, 120)
  await expect.poll(async () => (await middle(page, 'a')).y - before.y).toBeCloseTo(120, 0)
  const a = await box(page, 'a'), b = await box(page, 'b')
  const line = { x: (a.x + a.width + b.x) / 2, y: (await middle(page, 'l')).y }
  await page.mouse.click(line.x, line.y)
  const bend = (await page.locator('[data-handle="bend"]').boundingBox())!
  await drag(page, { x: bend.x + bend.width / 2, y: bend.y + bend.height / 2 }, 0, -50)
  await expect(shape(page, 'l').locator('path').nth(1)).toHaveAttribute('d', /Q/)
  await page.keyboard.press('Enter')
  await page.getByLabel('编辑文字').fill('十点')
  await page.keyboard.press('Enter')
  await expect(shape(page, 'l').getByText('十点')).toBeVisible()
})

test('同伴的选区可见，同时改颜色和位置都保留，跟随视角后自己移动即停止', async ({ page, peer }) => {
  await open(page, cards)
  await join(page, peer)
  const from = await middle(page, 'a'), at = await middle(peer, 'a')
  const top = (await box(page, 'a')).y
  await page.mouse.click(from.x, from.y)
  await expect(peer.locator('[data-selected-by]')).toHaveCount(1)
  await peer.mouse.move(at.x, at.y)
  await peer.mouse.down()
  await peer.mouse.move(at.x, at.y + 200, { steps: 5 })
  await button(page, '紫色').click()
  const wide = await box(page, 'a')
  const edge = (await page.locator('[data-resize]').boundingBox())!
  await drag(page, { x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 }, 70, 0)
  await peer.mouse.up()
  for (const view of [page, peer]) {
    await expect(shape(view, 'a').locator('path').first()).toHaveAttribute('stroke', '#8664ca')
    await expect.poll(async () => (await box(view, 'a')).y - top).toBeCloseTo(200, 0)
    await expect.poll(async () => (await box(view, 'a')).width - wide.width).toBeGreaterThan(60)
  }
  await page.mouse.move(900, 600)
  await peer.locator('[aria-label$=" 的光标"] button').click()
  await expect(peer.getByRole('button', { name: /^正在跟随/ })).toBeVisible()
  await button(page, '放大').click()
  await button(page, '放大').click()
  await expect(button(peer, '实际大小')).toHaveText('144%')
  await peer.mouse.move(700, 500)
  await peer.mouse.wheel(0, 30)
  await expect(peer.getByRole('button', { name: /^正在跟随/ })).toHaveCount(0)
  await peer.getByRole('button', { name: /^查看 .+ 的位置$/ }).click()
  await expect(peer.getByRole('button', { name: /^正在跟随/ })).toBeVisible()
})

test('断网提示不挡住工具，深色实心图形里的文字能看清', async ({ page, context }) => {
  await open(page, [{ id: 'a', type: 'ellipse', x: 0, y: 0, text: '排期', fill: 'solid', color: '#14532d' }])
  await context.setOffline(true)
  const notice = page.getByText(/连接中断/)
  await expect(notice).toBeVisible()
  await button(page, '橡皮擦').click({ timeout: 3000 })
  await context.setOffline(false)
  await saved(page)
  // Paint both colours, because computed styles keep color-mix() as an expression in some browsers.
  const [text, fill] = await shape(page, 'a').evaluate(node => {
    const label = [...node.querySelectorAll('*')].find(item => item.textContent === '排期' && !item.children.length)!
    const paint = document.createElement('canvas').getContext('2d')!
    return [getComputedStyle(label).color, getComputedStyle(node.querySelector('ellipse, path')!).fill].map(color => {
      paint.fillStyle = color
      paint.fillRect(0, 0, 1, 1)
      const [r, g, b] = paint.getImageData(0, 0, 1, 1).data
      return (r * 3 + g * 6 + b) / 10
    })
  })
  expect(Math.abs(text - fill)).toBeGreaterThan(110)
})

test('全选大量长名称图形后，光标消息不超过限制，连接保持', async ({ page, peer }) => {
  await open(page, Array.from({ length: 40 }, (_, i) => ({
    id: '图形'.repeat(20) + i, type: 'rect', x: i % 8 * 150, y: Math.floor(i / 8) * 90, w: 120, h: 60,
  })))
  await join(page, peer)
  await page.mouse.click(700, 780)
  await page.keyboard.press('ControlOrMeta+a')
  await expect(peer.locator('[data-selected-by]')).not.toHaveCount(0)
  await page.keyboard.press('/')
  await page.getByLabel('光标消息').fill('这里先放一放'.repeat(10))
  await expect(peer.locator('.ink-pointer b')).toContainText('这里先放一放')
  await saved(page)
  await page.keyboard.press('Escape')
  await expect(peer.locator('.ink-pointer b')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('k')
  await page.mouse.move(500, 400)
  await page.mouse.move(760, 520, { steps: 20 })
  await saved(page)
  await expect(peer.locator('[data-shape]')).toHaveCount(40)
})

test('拖动途中被同伴删除的图形不会重新出现，右键拷贝写入系统剪贴板', async ({ page, peer, context, browserName }) => {
  // Other browsers have no permission to grant here, so they check the pasted shape only.
  const readable = browserName === 'chromium'
  if (readable) await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page, cards)
  await join(page, peer)
  const a = await middle(page, 'a')
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(a.x, a.y + 150, { steps: 5 })
  const same = await middle(peer, 'a')
  await peer.mouse.click(same.x, same.y)
  await peer.keyboard.press('Delete')
  await saved(peer)
  await expect(shape(peer, 'a')).toHaveCount(0)
  await page.mouse.up()
  await expect(shape(page, 'a')).toHaveCount(0)
  await expect(shape(peer, 'a')).toHaveCount(0)
  const b = await middle(page, 'b')
  await page.mouse.click(b.x, b.y, { button: 'right' })
  await page.getByRole('menuitem', { name: /^拷贝/ }).click()
  if (readable) expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('叫车')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.locator('[data-kind="diamond"]')).toHaveCount(2)
})
