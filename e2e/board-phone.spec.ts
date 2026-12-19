import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({ hasTouch: true, viewport: { width: 320, height: 640 } })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const card = (page: Page, id: string) => page.locator('[data-shape="' + id + '"]')
const box = async (node: Locator) => (await node.boundingBox())!

async function expectReachable(controls: Locator) {
  await expect.poll(() => controls.evaluateAll(nodes => nodes.filter(node => {
    const b = node.getBoundingClientRect()
    return !node.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
  }).map(node => node.getAttribute('aria-label') ?? '缩放手柄'))).toEqual([])
}

async function createBoard(page: Page, firstWidth = 192) {
  await page.request.post('/api/session', { data: {} })
  const response = await page.request.post('/api/compose', { data: {
    title: '社区市集摊位安排', kind: 'board', shapes: [
      { id: 'title', type: 'text', text: '周末市集 · 入场路线', x: 0, y: -116 },
      { id: 'entry', type: 'note', text: '入口\n领取号码牌', x: 0, y: 0, w: firstWidth, color: '#1d876b' },
      { id: 'shop', type: 'note', text: '选购区\n挑选商品', x: firstWidth + 128, y: 0 },
      { id: 'exit', type: 'note', text: '出口\n归还号码牌', x: firstWidth + 448, y: 0, color: '#387cce' },
      { type: 'arrow', from: 'entry', to: 'shop' }, { type: 'arrow', from: 'shop', to: 'exit' },
    ],
  } })
  expect(response.ok()).toBe(true)
  return (await response.json()).id as string
}

test('窄屏读者能读清第一张便签、翻看相邻便签、切回全图并点选远处的便签', async ({ page }) => {
  const id = await createBoard(page)
  const room = '/api/rooms/' + id
  expect((await page.request.post(room + '/publish', { data: { revision: 1 } })).ok()).toBe(true)
  try {
    await page.goto('/p/' + id)
    const entry = card(page, 'entry')
    await expect(entry).toBeInViewport({ ratio: 0.99 })
    expect((await box(entry)).width).toBeGreaterThanOrEqual(160)
    await button(page, '下一项').tap()
    await expect(card(page, 'shop')).toBeInViewport({ ratio: 0.99 })
    await button(page, '上一项').tap()
    await expect(entry).toBeInViewport({ ratio: 0.99 })
    await button(page, '查看全部').tap()
    for (const id of ['title', 'entry', 'shop', 'exit']) {
      await expect(card(page, id)).toBeInViewport({ ratio: 0.99 })
    }
    const exit = card(page, 'exit')
    await exit.tap()
    await expect.poll(async () => (await box(exit)).width).toBeGreaterThanOrEqual(160)
    await expect(exit).toBeInViewport({ ratio: 0.99 })
    await expect(page.getByRole('toolbar', { name: '颜色和操作' })).toHaveCount(0)
    await expect(page.locator('[data-resize]')).toHaveCount(0)
  } finally {
    await page.request.post(room + '/unpublish', { data: { revision: 1 } })
  }
})

test('超宽便签也能翻页，旋转屏幕后保留全图', async ({ page }) => {
  const id = await createBoard(page, 440)
  const invite = await page.request.post('/api/rooms/' + id + '/invite', { data: { access: 'read' } })
  expect(invite.ok()).toBe(true)
  const { key } = await invite.json()
  await page.context().clearCookies()
  await page.goto('/room/' + id + '#edit=' + key)
  await expect(card(page, 'entry')).toBeInViewport({ ratio: 0.99 })
  await button(page, '下一项').tap()
  await expect(card(page, 'shop')).toBeInViewport({ ratio: 0.99 })
  await page.setViewportSize({ width: 812, height: 375 })
  await button(page, '查看全部').tap()
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(card(page, 'entry')).toBeInViewport({ ratio: 0.99 })
  await expect(card(page, 'exit')).toBeInViewport({ ratio: 0.99 })
})

test('横屏和短屏编辑时，便签、调色栏和缩放手柄均可操作', async ({ page }) => {
  const id = await createBoard(page)
  await page.setViewportSize({ width: 668, height: 320 })
  await page.goto('/room/' + id)
  const shop = card(page, 'shop')
  const handle = page.locator('[data-resize]')
  const palette = page.getByRole('toolbar', { name: '颜色和操作' })
  for (const [width, height] of [[668, 320], [568, 320], [812, 375], [320, 640], [320, 480]]) {
    await page.setViewportSize({ width, height })
    await button(page, '查看全部').tap()
    await expect(card(page, 'entry')).toBeInViewport({ ratio: 0.99 })
    await expect(card(page, 'exit')).toBeInViewport({ ratio: 0.99 })
    const edge = card(page, 'exit')
    await expect.poll(() => edge.evaluate(node => {
      const b = node.getBoundingClientRect()
      return node.contains(document.elementFromPoint(b.right - 4, b.bottom - 4))
    })).toBe(true)
    await shop.tap()
    await expect(handle).toBeInViewport({ ratio: 0.99 })
    const target = await box(shop)
    const resize = await box(handle)
    const colors = await box(palette)
    expect(target.y + target.height).toBeLessThan(colors.y)
    expect(resize.y + resize.height).toBeLessThan(colors.y)
    expect(target.width).toBeGreaterThanOrEqual(150)
    await expectReachable(page.getByRole('toolbar').getByRole('button').or(handle))
    await button(page, '珊瑚红').tap()
    await expect(button(page, '珊瑚红')).toHaveAttribute('aria-pressed', 'true')
  }
  await button(page, '复制').tap()
  await expect(page.locator('[data-kind="note"]')).toHaveCount(4)
  await button(page, '删除').tap()
  await expect(page.locator('[data-kind="note"]')).toHaveCount(3)
})

test('编辑时单指拖动空白处能平移整幅白板，拖动手柄只改变选中便签的大小', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', '触屏拖动需要 Chromium 模拟触点。')
  const id = await createBoard(page)
  await page.goto('/room/' + id)
  const entry = card(page, 'entry')
  await expect(entry).toBeInViewport()
  const touch = await page.context().newCDPSession(page)
  async function drag(x: number, y: number, dx: number, dy: number) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x, y }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: x + dx, y: y + dy }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const origin = await box(entry)
  await drag(245, 170, -30, 10)
  await expect.poll(async () => (await box(entry)).x).toBeCloseTo(origin.x - 30, 0)
  await entry.tap()
  const start = await box(entry)
  const handle = await box(page.locator('[data-resize]'))
  await drag(handle.x + handle.width / 2, handle.y + handle.height / 2, 25, 9)
  await expect.poll(async () => (await box(entry)).width).toBeCloseTo(start.width + 25, 0)
  await button(page, '撤销').tap()
  await expect.poll(async () => (await box(entry)).width).toBeCloseTo(start.width, 0)
  await expect(button(page, '撤销')).toBeDisabled()
  await touch.detach()
})
