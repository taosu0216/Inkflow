import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { composeNative, describeNative } from '../../sdk/public.ts'
import { project } from './document.mjs'

assert.deepEqual(describeNative(composeNative(project)), project)
const channel = process.env.INKFLOW_BROWSER || (existsSync(chromium.executablePath()) ? undefined : 'chrome')
const browser = await chromium.launch({ headless: true, channel })
const blocks = project.blocks.filter((b) => b.type === 'embed')
const { promise: readingStarted, resolve: signalRead } = Promise.withResolvers()
let row = null,
  rejectNext = false,
  delayNext = false,
  finishDelay,
  canceled = false
const windows = [],
  error = []
const list = () => (row ? [structuredClone(row)] : [])
const announce = () =>
  Promise.all(
    windows.map(({ page }) =>
      page.evaluate(() =>
        document.querySelectorAll('iframe').forEach((f) => f.contentWindow.postMessage('change', '*')),
      ),
    ),
  )
const getWindow = async (width) => {
  const page = await browser.newPage({ viewport: { width, height: 795 } })
  page.on('pageerror', (e) => {
    error.push(e)
    console.log(e)
  })
  await page.route('**/*', (r) => r.abort())
  await page.exposeFunction('simulateList', async () => {
    const records = list()
    if (delayNext) {
      delayNext = false
      signalRead()
      await new Promise((r) => (finishDelay = r))
    }
    return records
  })
  await page.exposeFunction('simulatePut', async (collection, key, value, version) => {
    assert.equal(collection, 'decisions')
    if (rejectNext) {
      rejectNext = false
      return { error: 'offline' }
    }
    if (canceled || version !== (row?.version ?? 0)) return { error: 'conflict' }
    row = { key, value, version: version + 1 }
    await announce()
    return { rows: list() }
  })
  const load = async () => {
    await page.setContent(
      '<meta charset="utf-8"><style>body{margin:0}iframe{width:100%;display:block;border:0}</style>',
    )
    await page.evaluate((blocks) => {
      // Keep the failure and timing controls in the test page, outside the example.
      function installData() {
        window.inkflow = {
          data: {
            list: (name) => parent.simulateList(name),
            async put(...args) {
              const response = await parent.simulatePut(...args)
              if (response.error) throw { code: response.error }
              return response.rows
            },
            subscribe(_, callback) {
              const change = (event) => {
                if (event.data === 'change') callback()
              }
              window.addEventListener('message', change)
              return () => window.removeEventListener('message', change)
            },
          },
        }
      }
      for (const block of blocks) {
        const iframe = document.createElement('iframe')
        iframe.height = block.height
        iframe.srcdoc = block.html.replace(
          '<script>',
          '<script>(' + installData.toString() + ')()</script><script>',
        )
        document.body.appendChild(iframe)
      }
    }, blocks)
    await page.frameLocator('iframe').first().locator('[data-choice=wait]:enabled').waitFor({ timeout: 2500 })
  }
  await load()
  const q = page.frameLocator('iframe').first(),
    p = page.frameLocator('iframe').last()
  const ctx = { page, q, p, load }
  windows.push(ctx)
  return ctx
}
const act = (frame, name) => frame.getByRole('button', { name, exact: true }).click({ timeout: 2800 })
const expectText = (frame, text) => frame.getByText(text, { exact: false }).first().waitFor({ timeout: 2500 })
const inspect = async (ctx, label) => {
  const metrics = await Promise.all(
    ctx.page
      .frames()
      .slice(1)
      .map((f) =>
        f.evaluate(() => {
          let root = document.querySelector('.phone') || document.querySelector('section')
          let actual = Math.max(
            ...Array.from(root.querySelectorAll('button:not([hidden]), h2, .home, .message, footer')).map(
              (btn) => btn.getBoundingClientRect().bottom,
            ),
          )
          return {
            screen: innerWidth,
            width: document.documentElement.scrollWidth,
            height: innerHeight,
            body: document.body.offsetHeight,
            bottom: root.getBoundingClientRect().bottom,
            actual,
          }
        }),
      ),
  )
  for (const m of metrics) {
    assert.ok(
      m.screen >= m.width && m.actual <= m.bottom + 1 && m.actual <= m.height + 1,
      label + ' ' + JSON.stringify(m),
    )
  }
}
try {
  const a = await getWindow(650),
    b = await getWindow(272)
  await expectText(a.p, '两项并列')
  await act(a.q, '加入候补')
  await expectText(b.p, '主按钮 · 加入候补')
  await expectText(b.q, '已保存')
  await act(b.p, '加入候补')
  await act(b.p, '确认候补')
  await expectText(b.p, '候补第 3 位')
  await expectText(a.p, '本场已满')
  await act(b.p, '退出候补')
  await act(b.q, '改选场次')
  await expectText(a.p, '主按钮 · 改选场次')
  await act(a.p, '改选场次')
  await act(a.p, '6 月 13 日 14:00–16:00 余 1 位')
  await act(a.p, '确认预约')
  await expectText(a.p, '6 月 13 日 周日 · 14:00–16:00')
  await act(a.p, '返回课程')
  await b.load()
  await expectText(b.p, '主按钮 · 改选场次')
  await act(a.q, '撤回决定')
  await expectText(b.p, '两项并列')
  canceled = true
  await act(a.q, '改选场次')
  await expectText(a.q, '同事改了选择')
  await expectText(b.p, '两项并列')
  canceled = false
  await act(a.q, '加入候补')
  await expectText(b.p, '主按钮 · 加入候补')
  rejectNext = true
  await act(b.q, '改选场次')
  await expectText(b.q, '请核对保存结果')
  await expectText(a.p, '主按钮 · 加入候补')
  for (const width of [210, 240, 272, 320, 390, 700]) {
    await b.page.setViewportSize({ width, height: 795 })
    await inspect(b, 'full')
    await act(b.p, '加入候补')
    await inspect(b, 'wait')
    await act(b.p, '确认候补')
    await inspect(b, 'queued')
    await act(b.p, '退出候补')
    await act(b.p, '改选场次')
    await inspect(b, 'switch')
    await act(b.p, '确认预约')
    await inspect(b, 'booked')
    await act(b.p, '重新试用')
  }
  delayNext = true
  await a.q.locator('body').evaluate(() => window.dispatchEvent(new Event('online')))
  await readingStarted
  await act(a.q, '改选场次')
  await expectText(b.p, '主按钮 · 改选场次')
  finishDelay()
  await expectText(a.p, '主按钮 · 改选场次')
  await a.q.locator('[data-choice="switch"][aria-pressed="true"]').waitFor({ timeout: 2000 })
  assert.equal(error.length, 0)
  console.log('已核对两人改选、撤回、刷新、保存失败、选择冲突和窄屏操作。')
} finally {
  await browser.close()
}
