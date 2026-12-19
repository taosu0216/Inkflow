import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

test('React 表单支持回车、原生校验与提交按钮，作品内处理数据', async ({ page }) => {
  await page.request.post('/api/session', { data: {} })
  const created = await page.request.post('/api/rooms', { data: {
    title: '讲座签到', kind: 'react', files: {
      'main.tsx': `import { useState } from 'react'
        export default function App(){
          const [names,add] = useState([])
          return <form onSubmit={e => {
            e.preventDefault()
            add([...names,new FormData(e.currentTarget).get('attendee')])
            e.currentTarget.reset()
          }}>
            <input required name="attendee" />
            <button>签到</button><output>{names.join('、')}</output>
          </form>
        }`,
    },
  } })
  expect(created.ok()).toBe(true)
  const { id } = await created.json()
  await page.goto('/room/' + id)
  const app = page.frameLocator('iframe[title="作品预览"]')
  const field = app.getByRole('textbox')
  await field.fill('访客甲')
  await field.press('Enter')
  await expect(app.locator('output')).toHaveText('访客甲')
  await app.getByRole('button').click()
  await field.fill('访客乙')
  await app.getByRole('button').click()
  await expect(app.locator('output')).toHaveText('访客甲、访客乙')
})

test('整包子页可拼接图片、背景和预加载地址，原生表单不能向站外提交', async ({ page }) => {
  const submitted: string[] = []
  await page.route('https://outside.invalid/**', route => {
    submitted.push(route.request().url())
    return route.abort()
  })
  await page.request.post('/api/session', { data: {} })
  const image = (size: number) => strToU8(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="20">
    <rect width="100%" height="100%" fill="orange"/></svg>`)
  const archive = zipSync({
    'dist/index.html': strToU8('<a href="/pages/book.html">选择作品</a>'),
    'dist/media/杯子.svg': image(37), 'dist/media/花瓶.svg': image(49),
    'dist/chunks/theme.css': strToU8('#detail { border: 3px solid orange }'),
    'dist/chunks/theme.js': strToU8(`
      const style = document.createElement('link')
      style.rel = 'stylesheet'
      style.href = new URL('./theme.css', import.meta.url).href
      style.onload = () => document.querySelector('#detail').dataset.ready ??= 'yes'
      style.onerror = () => document.querySelector('#detail').dataset.ready ??= 'no'
      document.head.appendChild(style)
    `),
    'dist/pages/book.html': strToU8(`
      <script type="module" src="../chunks/theme.js"></script>
      <form action="https://outside.invalid/book"><input name="selection" value="杯子">
        <button>试订</button><output></output></form>
      <div id="detail"></div>
      <script>
        const form = document.querySelector('form')
        const detail = document.getElementById('detail')
        form.onsubmit = event => {
          document.querySelector('output').textContent = '已提交'
        }
        function show(name) {
          const path = '/media/' + encodeURIComponent(name) + '.svg?v=2#art'
          detail.innerHTML = '<img alt="作品" src="../media/' + name + '.svg?small">'
          detail.style.backgroundImage = 'url("' + path + '")'
          const preload = new Image()
          preload.onload = () => detail.dataset.width = preload.naturalWidth
          preload.src = inkflow.asset(path)
        }
        form.oninput = event => show(event.target.value)
        show(form.elements.selection.value)
      </script>`),
  })
  const created = await page.request.post('/api/bundles?title=Gallery', {
    headers: { 'Content-Type': 'application/zip' }, data: Buffer.from(archive),
  })
  expect(created.ok()).toBe(true)
  const { id } = await created.json()
  await page.goto('/room/' + id)
  const app = page.frameLocator('iframe[title="作品预览"]')
  await app.getByRole('link').click()
  const detail = app.locator('#detail')
  const width = () => app.getByAltText('作品').evaluate(img => (img as HTMLImageElement).naturalWidth)
  await expect.poll(width).toBe(37)
  await expect(detail).toHaveAttribute('data-width', '37')
  await expect(detail).toHaveCSS('background-image', /data:image\/svg\+xml;.*#art/)
  await expect(detail).toHaveAttribute('data-ready', 'yes')
  await expect(detail).toHaveCSS('border-top-width', '3px')
  await app.getByRole('textbox').fill('花瓶')
  await expect.poll(width).toBe(49)
  await expect(detail).toHaveAttribute('data-width', '49')
  await app.getByRole('textbox').press('Enter')
  await expect(app.locator('output')).toHaveText('已提交')
  expect(submitted).toEqual([])
})
