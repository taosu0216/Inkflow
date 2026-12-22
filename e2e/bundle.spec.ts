import { expect, test, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { build } from 'vite'
import { manageSpaces, side } from './side'

const require = createRequire(import.meta.url)
const exec = promisify(execFile)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const frame = (page: Page) => page.frameLocator('iframe[title="作品预览"]')

async function viteApp(root: string) {
  mkdirSync(join(root, 'src'))
  mkdirSync(join(root, 'more'))
  writeFileSync(join(root, 'index.html'), `<!doctype html><html><head>
    <script type="module" src="/src/app.jsx"></script>
    </head><body><div id="root"></div><a href="more/index.html">看说明</a></body></html>`)
  writeFileSync(join(root, 'more/index.html'), '<body><h1>旅行说明</h1><a href="../index.html">回到首页</a></body>')
  writeFileSync(join(root, 'src/app.jsx'), `import React, {useState} from 'react'
    import {createRoot} from 'react-dom/client'
    import logo from './sun.svg'
    import './style.css'
    function App(){
      const [value, change] = useState('开始')
      return <main><img alt="太阳" src={logo} /><h1>海上旅行</h1>
        <button onClick={async()=>change((await import('./actions.js')).label)}>{value}</button>
      </main>
    }
    createRoot(document.querySelector('#root')).render(<App/>)`)
  writeFileSync(join(root, 'src/actions.js'), 'import "./actions.css"; export const label="已经出发"')
  writeFileSync(join(root, 'src/actions.css'), 'button{background-color:#ffe1ab}')
  writeFileSync(join(root, 'src/style.css'), 'h1{color:#175e53}main{background:url("./sun.svg")}')
  writeFileSync(join(root, 'src/sun.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="35" height="35"><circle cx="18" cy="18" r="16" fill="orange"/></svg>')
  writeFileSync(join(root, 'server.js'), 'export default {async fetch(){return Response.json({ok:true})}}')
  await build({
    root, configFile: false, logLevel: 'silent',
    resolve: { alias: { 'react-dom/client': require.resolve('react-dom/client'), react: require.resolve('react') } },
    build: { assetsInlineLimit: 0, rollupOptions: { input: [join(root, 'index.html'), join(root, 'more/index.html')] } },
  })
  const archive = join(root, 'app.zip')
  await exec(process.execPath, ['sdk/bundle.ts', 'pack', root, archive])
  return archive
}

test('上传多页 React 作品，运行分包，发布后只公开前端，更新草稿保留公开版', async ({ page, browser }) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'inkflow-e2e-')))
  const viewer = await browser.newPage()
  try {
    const file = await viteApp(dir)
    // Only someone with an account has a space to upload into.
    await page.request.post('/api/session', { data: {} })
    await page.goto('/new')
    await manageSpaces(page)
    await page.getByLabel('上传 ZIP 作品包').setInputFiles(file)
    await page.getByLabel('作品包名称').fill('旅行清单')
    await button(page, '创建并打开').click()
    await page.waitForURL(/\/room\//)
    const app = frame(page)
    await expect(app.getByRole('heading', { name: '海上旅行' })).toHaveCSS('color', 'rgb(23, 94, 83)')
    await expect.poll(() => app.getByAltText('太阳').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(35)
    await app.getByRole('button', { name: '开始' }).click()
    await expect(app.getByText('已经出发')).toBeVisible()
    await expect(app.getByRole('button')).toHaveCSS('background-color', 'rgb(255, 225, 171)')
    await app.getByRole('link', { name: '看说明' }).click()
    await expect(app.getByText('旅行说明')).toBeVisible()
    await app.getByRole('link', { name: '回到首页' }).click()
    await expect(app.getByText('海上旅行')).toBeVisible()

    await manageSpaces(page)
    const download = page.waitForEvent('download')
    await button(page, '下载当前作品包和源码').click()
    expect(readFileSync(await (await download).path()).equals(readFileSync(file))).toBe(true)
    await button(page, '关闭面板').click()
    await button(page, '发布').click()
    await button(page, '确认发布').click()
    const publicUrl = await page.getByLabel('公开链接').inputValue()
    await viewer.goto(publicUrl)
    await expect(frame(viewer).getByText('海上旅行')).toBeVisible()
    await expect(viewer.getByRole('complementary', { name: 'inkFlow' })).toHaveCount(0)
    const publicZip = publicUrl.replace('/p/', '/api/p/') + '/bundle'
    const response = await viewer.request.get(publicZip)
    expect(response.ok()).toBeTruthy()
    const files = Object.keys(unzipSync(await response.body()))
    expect(files).toContain('dist/index.html')
    expect(files.every(file => file.startsWith('dist/'))).toBeTruthy()
    expect((await viewer.request.get(publicZip + '?source=1')).status()).toBe(403)

    await button(page, '关闭面板').click()
    await manageSpaces(page)
    await page.getByLabel('上传 ZIP 作品包').setInputFiles({
      name: 'update.zip', mimeType: 'application/zip',
      buffer: Buffer.from(zipSync({ 'dist/index.html': strToU8('<h1>新的草稿</h1>') })),
    })
    await button(page, '更新当前作品').click()
    await button(page, '确认更新').click()
    await expect(frame(page).getByText('新的草稿')).toBeVisible()
    await viewer.reload()
    await expect(frame(viewer).getByText('海上旅行')).toBeVisible()
    await side(page, '版本')
    await page.locator('.if-version').filter({ hasText: '已发布' }).getByRole('button', { name: '预览' }).click()
    await expect(page.frameLocator('.if-history iframe').getByText('海上旅行')).toBeVisible()
  } finally {
    await viewer.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Agent 用空间授权上传和下载作品包，修改服务端代码，核对草稿与公开页', async ({ page, browser, baseURL }) => {
  const session = await page.request.post('/api/session', { data: {} })
  expect(session.ok()).toBeTruthy()
  const { workspaces, activeProject } = await session.json()
  const tokens = '/api/workspaces/' + workspaces[0].id + '/tokens'
  const issued = await page.request.post(tokens, { data: { name: '应用作者' } })
  expect(issued.ok()).toBeTruthy()
  const { id, token } = await issued.json()
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'inkflow-agent-')))
  const copy = join(root, 'copy')
  const viewer = await browser.newPage()
  const cli = async (...args: string[]) => {
    const result = await exec(process.execPath, ['sdk/bundle.ts', ...args], { env: {
      PATH: process.env.PATH, INKFLOW_ORIGIN: baseURL!, INKFLOW_CREATE_KEY: token, INKFLOW_PROJECT: activeProject,
    } })
    expect((result.stdout + result.stderr).includes(token)).toBe(false)
    return JSON.parse(result.stdout)
  }
  const server = (delta: number) => `export default {
    async fetch(request) {
      const { value } = await request.json()
      return Response.json({ answer: value + ${delta} })
    }
  }`
  async function run(page: Page, url: string, expected: string) {
    await page.goto(url)
    const button = frame(page).getByRole('button')
    // Chrome 可能丢掉发给刚载入的沙箱框架的点击，所以点到算出结果为止。
    await expect(async () => {
      await button.click({ timeout: 2000 })
      await expect(button).toHaveText(expected, { timeout: 3000 })
    }).toPass({ timeout: 30000 })
  }
  try {
    mkdirSync(join(root, 'dist'))
    writeFileSync(join(root, 'dist/index.html'), `<button>计算</button>
      <script>document.querySelector('button').onclick = async function() {
        this.textContent = (await window.inkflow.run('/count', { value: 41 })).answer
      }</script>`)
    writeFileSync(join(root, 'server.js'), server(1))
    const { roomUrl } = await cli('push', root, '加法')
    expect(new URL(roomUrl).hash).toEqual('')
    await run(page, roomUrl, '42')
    await cli('pull', copy, root)
    for (const dir of [root, copy]) {
      const state = readFileSync(join(dir, '.inkflow.local.json'), 'utf8')
      expect(state.includes(token)).toBe(false)
      expect(JSON.parse(state).key).toEqual('')
    }
    expect(readFileSync(join(copy, 'server.js'), 'utf8')).toEqual(server(1))
    writeFileSync(join(copy, 'server.js'), server(2))
    const updated = await cli('push', copy)
    expect(updated.roomUrl).toBe(roomUrl)
    expect(updated.revision).toBe(2)
    const published = await cli('publish', copy)
    await run(viewer, published.publicUrl, '43')
  } finally {
    await viewer.close()
    rmSync(root, { recursive: true, force: true })
    expect((await page.request.delete(tokens + '/' + id)).ok()).toBeTruthy()
  }
})
