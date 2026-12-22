import {expect, test, type Locator, type Page} from '@playwright/test'
import { side, sidebar } from './side'

const button = (page: Page, name: string) => page.getByRole('button', {name, exact: true})
const app = (page: Page) => page.frameLocator('iframe[title="作品预览"]')
const editor = (page: Page) => page.locator('.cm-content')
const file = (page: Page) => page.getByLabel('项目文件')

/** The status in the head of the source editor, where saving was asked for. */
const sourceSaved = (page: Page) => expect(page.getByRole('complementary', {name:'编辑源码'}).getByText('已保存', {exact:true})).toBeVisible()
/** Whether something else lies over the middle of a control. */
const covered = (target: Locator) => target.evaluate(node => {
  const box = node.getBoundingClientRect()
  return !node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
})

async function createReact(page: Page) {
  await page.goto('/new')
  await button(page, '新建作品').click()
  await button(page, 'React').click()
  await button(page, '创建并打开').click()
  await expect(app(page).getByRole('button', {name:'点击次数 0'})).toBeVisible()
}

async function replaceCode(page: Page, contents: string) {
  await editor(page).focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(contents)
}

async function submitName(page: Page, action: '新建文件' | '重命名文件', value: string) {
  await page.getByRole('textbox', {name:action}).fill(value)
  await button(page, '确定').click()
}

test('入口受保护，组件改名和切换文件后，读者能看到组件和样式', async ({page, browser}) => {
  await createReact(page)
  await side(page, '编辑源码')
  await expect(button(page, '删除文件')).toBeDisabled()
  await expect(button(page, '重命名文件')).toBeDisabled()
  await button(page, '新建文件').click()
  await submitName(page, '新建文件', 'Title.tsx')
  await replaceCode(page, "import React from 'react'; export default function Title(){return <h1>东区取书</h1>}")
  await button(page, '重命名文件').click()
  await submitName(page, '重命名文件', 'main.tsx')
  await expect(page.getByRole('alert')).toContainText('同名')
  await expect(file(page)).toHaveValue('Title.tsx')
  await submitName(page, '重命名文件', 'ui/Title.tsx')
  await button(page, '删除文件').click()
  await button(page, '取消').click()
  await expect(editor(page)).toContainText('东区取书')
  await file(page).selectOption('styles.css')
  await replaceCode(page, 'h1{color:#216757}')
  await file(page).selectOption('main.tsx')
  await replaceCode(page, "import React from 'react'; import Title from './ui/Title'; export default function App(){return <Title/>}")
  await expect(app(page).getByRole('heading', {name:'东区取书'})).toHaveCSS('color','rgb(33, 103, 87)')
  await page.keyboard.press('ControlOrMeta+s')
  await sourceSaved(page)
  await page.keyboard.press('Escape')
  await expect(file(page)).not.toBeVisible()
  await button(page, '发布').click()
  await button(page, '确认发布').click()
  const viewer = await browser.newPage()
  try {
    await viewer.goto(await page.getByLabel('公开链接').inputValue())
    await expect(app(viewer).getByRole('heading', {name:'东区取书'})).toHaveCSS('color','rgb(33, 103, 87)')
  } finally {
    await viewer.close()
    await button(page, '撤下公开作品').click()
    await button(page, '确认撤下').click()
    await expect(button(page, '发布作品')).toBeVisible()
  }
})

test('文件名不适合公开时，手机编辑器保留输入、原名和原文，改用有效名称后可以继续保存', async ({page}) => {
  await page.setViewportSize({width:320,height:480})
  await page.goto('/new')
  await side(page, '编辑源码')
  await button(page, '新建文件').click()
  // On a phone the editor takes the whole screen. Neither the menu nor the list shows over it.
  await expect.poll(() => covered(button(page, '展开 inkFlow 菜单'))).toBe(true)
  await expect(button(page, '新建作品')).toBeHidden()
  await submitName(page, '新建文件', '.env')
  await expect(page.getByRole('alert')).toContainText('隐藏文件')
  await expect(page.getByRole('textbox', {name:'新建文件'})).toHaveValue('.env')
  await expect(file(page)).toHaveValue('index.html')
  await submitName(page, '新建文件', 'notes.md')
  await replaceCode(page, '午后开放')
  await button(page,'重命名文件').click()
  await submitName(page, '重命名文件', 'assets/.env.local')
  await expect(page.getByRole('alert')).toContainText('隐藏文件')
  await expect(file(page)).toHaveValue('notes.md')
  await expect(editor(page)).toContainText('午后开放')
  await submitName(page, '重命名文件', 'assets/notes.md')
  await button(page,'保存').click()
  await sourceSaved(page)
  await page.reload()
  await side(page, '编辑源码')
  await file(page).selectOption('assets/notes.md')
  await expect(editor(page)).toContainText('午后开放')
  await button(page, '关闭源码，查看作品').click()
  await expect.poll(() => covered(button(page, '展开 inkFlow 菜单'))).toBe(false)
})

test('导入损坏的文件后可重选同名文件，连接中断后重试保留自定名称和内容', async ({page}) => {
  await page.setViewportSize({width:375,height:667})
  await page.goto('/new')
  await side(page, '新建作品')
  const upload = (text:string) => page.getByLabel('导入 inkFlow 草稿').setInputFiles({
    name:'guide.json', mimeType:'application/json', buffer:Buffer.from(text),
  })
  await upload('{"kind":')
  await expect(page.getByRole('alert')).toContainText('无法读取')
  await upload(JSON.stringify({title:'导览', kind:'markdown', files:{'index.md':'# 入口在一层'}}))
  const title = page.getByLabel('作品名称')
  await title.fill('春季导览')
  await page.route(url => url.pathname === '/api/rooms', route => route.abort(), {times:1})
  await button(page,'创建并打开').click()
  await expect(page.getByRole('alert')).toContainText('连接失败')
  await expect(title).toHaveValue('春季导览')
  await button(page,'创建并打开').click()
  await expect(app(page).getByRole('heading',{name:'入口在一层'})).toBeVisible()
  await button(page, '展开 inkFlow 菜单').click()
  await expect(sidebar(page).getByRole('region', {name:'当前作品'})).toContainText('春季导览')
})

test('保存遇到服务中断，作者可以保留本地修改，用快捷键重试并刷新查看', async ({page}) => {
  await createReact(page)
  await side(page,'编辑源码')
  const address = '/api/rooms/'+new URL(page.url()).pathname.split('/').pop()
  await page.route(address, route => route.request().method() === 'PUT'
    ? route.fulfill({status:503, json:{error:'unavailable'}})
    : route.continue())
  await replaceCode(page,"import React from 'react'; export default function App(){ return <h1>下午闭馆</h1> }")
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(editor(page)).toContainText('下午闭馆')
  await expect(app(page).getByRole('heading',{name:'下午闭馆'})).toBeVisible()
  await page.unroute(address)
  await page.keyboard.press('ControlOrMeta+s')
  await sourceSaved(page)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.reload()
  await expect(app(page).getByRole('heading',{name:'下午闭馆'})).toBeVisible()
})

test('菜单和演示保留交互，焦点在作品内时按 Escape 退出，重新载入才重置预览', async ({page}) => {
  // Exercise presentation in hosts where the browser cannot provide native fullscreen.
  await page.addInitScript(() => {
    if (window === window.top) Object.defineProperty(Element.prototype, 'requestFullscreen', {value:undefined})
  })
  await createReact(page)
  const count = (n:number) => app(page).getByRole('button',{name:'点击次数 '+n})
  await count(0).click()
  await side(page, '演示')
  await expect(button(page,'退出演示')).toBeVisible()
  await expect(sidebar(page)).toHaveCount(0)
  await count(1).click()
  await page.keyboard.press('Escape')
  await expect(sidebar(page)).toBeVisible()
  await expect(count(2)).toBeVisible()
  await side(page,'设置')
  await button(page,'重新载入预览').click()
  await expect(count(0)).toBeVisible()
})

test('源码预览能指出语法错误和缺少的组件，补齐文件后恢复交互', async ({page}) => {
  await createReact(page)
  await side(page, '编辑源码')
  await replaceCode(page, 'export default function App() { return <main>')
  await expect(page.getByRole('alert')).toContainText('main.tsx')
  await replaceCode(page, "import Queue from './Queue'; export default function App(){ return <Queue/> }")
  await expect(app(page).getByText(/找不到文件.*Queue/)).toBeVisible()
  await button(page, '新建文件').click()
  await submitName(page, '新建文件', 'Queue.tsx')
  await replaceCode(page, `import {useState} from 'react'
    export default function Queue() {
      const [n, set] = useState(1)
      return <button onClick={() => set(n + 1)}>取书号 {n}</button>
    }`)
  await app(page).getByRole('button', {name:'取书号 1'}).click()
  await expect(app(page).getByRole('button', {name:'取书号 2'})).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
