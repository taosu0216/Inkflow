import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { describeNative } from '../sdk/native'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const editor = (page: Page) => page.getByRole('textbox', { name: '文档正文' })
const viewer = (page: Page) => page.getByRole('document', { name: '文档正文' })
const saved = (page: Page) => expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
const menu = async (page: Page, action: string) => {
  await button(page, '展开 inkFlow 菜单').click()
  await button(page, action).click()
}

async function open(page: Page, peer: Page, observer: Page) {
  await page.request.post('/api/session', {data:{}})
  const data = {kind:'document', title:'沿线踏勘', blocks:[{type:'paragraph', text:'沿河'}]}
  const {id} = await (await page.request.post('/api/compose', {data})).json()
  const path = '/api/rooms/' + id
  const invite = async (reader: Page, access: string) => {
    const {key} = await (await page.request.post(path + '/invite', {data:{access}})).json()
    await reader.goto('/room/' + id + '#edit=' + key)
  }
  await Promise.all([page.goto('/room/' + id), invite(peer,'edit'), invite(observer,'comment')])
  await Promise.all([saved(page), saved(peer), expect(viewer(observer)).toContainText('沿河')])
  return path
}

test('连续输入通过协作连接传给编辑者，评论者能看到整句，下载和发布保留最后一字', async ({page,browser}) => {
  const peer = await browser.newPage()
  const observer = await browser.newPage()
  const publicPage = await browser.newPage()
  let path = ''
  try {
    path = await open(page, peer, observer)
    await editor(page).click()
    await page.keyboard.press('End')
    await page.keyboard.insertText('出发')
    await expect(editor(peer)).toContainText('出发')
    await expect(viewer(observer)).toContainText('出发')
    const reads = [0, 0, 0]
    ;[page, peer, observer].forEach((tab, index) => tab.on('request', request => {
      if (request.method() === 'GET' && new URL(request.url()).pathname === path) reads[index]++
    }))
    const phrase = 'Take the north bridge'
    await page.keyboard.type(phrase)
    await expect(editor(peer)).toContainText(phrase)
    await saved(page)
    await expect(viewer(observer)).toContainText(phrase)
    await saved(peer)
    console.log('整份草稿读取次数（本人、同伴、评论者）', reads)
    expect.soft(reads.slice(0,2)).toEqual([0, 0])
    expect.soft(reads[2]).toBeLessThan(phrase.length / 2)

    await menu(peer, '设置')
    const [download] = await Promise.all([peer.waitForEvent('download'), button(peer, '下载草稿').click()])
    const project = JSON.parse(readFileSync(await download.path(), 'utf8'))
    expect(JSON.stringify(describeNative(project))).toContain(phrase)
    await button(peer, '关闭面板').click()
    await menu(peer, '发布')
    await button(peer, '确认发布').click()
    const link = await peer.getByLabel('公开链接', {exact:true}).inputValue()
    await publicPage.goto(link)
    await expect(viewer(publicPage)).toContainText(phrase)
    await page.keyboard.insertText('施工中')
    await expect(editor(peer)).toContainText('施工中')
    await publicPage.reload()
    await expect(viewer(publicPage)).toContainText(phrase)
    await expect(viewer(publicPage)).not.toContainText('施工中')
  } finally {
    if (path) {
      const {revision, published} = await (await page.request.get(path)).json()
      if (published) await page.request.post(path + '/unpublish', {data:{revision}})
    }
    await Promise.all([peer.close(),observer.close(),publicPage.close()])
  }
})

test('同伴的正文先于改名请求到达，两处更改都保留；核对发布时的新正文要求再次确认', async ({page,browser}) => {
  const peer = await browser.newPage()
  const observer = await browser.newPage()
  const arrived = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  try {
    const path = await open(page, peer, observer)
    await menu(page, '设置')
    await page.getByLabel('作品名称').fill('步道记录')
    let first = true
    await page.route(path, async route => {
      if (first && route.request().method() === 'PUT') {
        first = false
        arrived.resolve()
        await resume.promise
      }
      await route.continue()
    })
    await button(page,'修改名称').click()
    await arrived.promise
    await editor(peer).click()
    await peer.keyboard.insertText('经北桥')
    await expect(viewer(observer)).toContainText('经北桥')
    resume.resolve()
    await expect(button(page, '发布')).toBeEnabled()
    const {draft} = await (await page.request.get(path)).json()
    expect(draft.title).toBe('步道记录')
    expect(JSON.stringify(describeNative(draft))).toContain('经北桥')
    await button(page,'发布').click()
    await expect(button(page,'确认发布')).toBeEnabled()
    await peer.keyboard.insertText('到堤坝')
    await expect(page.getByText(/草稿已更新/)).toBeVisible()
    await expect(button(page,'确认发布')).toBeDisabled()
    await button(page,'关闭面板').click()
    await menu(page,'演示')
    await expect(viewer(page)).toContainText('到堤坝')
    await peer.keyboard.insertText('传回新消息')
    await expect(viewer(page)).toContainText('传回新消息')
  } finally {
    resume.resolve()
    await Promise.all([peer.close(),observer.close()])
  }
})

test('两人修改作品名称，保留同伴先保存的名字和自己尚未提交的输入', async ({page,browser}) => {
  const peer = await browser.newPage()
  const observer = await browser.newPage()
  try {
    const path = await open(page, peer, observer)
    await menu(page, '设置')
    await page.getByLabel('作品名称').fill('沿线笔记')
    await menu(peer, '设置')
    await peer.getByLabel('作品名称').fill('新版路线')
    await button(peer,'修改名称').click()
    await expect(page.getByRole('alert')).toContainText('新版路线')
    await expect(page.getByLabel('作品名称')).toHaveValue('沿线笔记')
    await expect(button(page,'修改名称')).toBeDisabled()
    const {draft} = await (await page.request.get(path)).json()
    expect(draft.title).toBe('新版路线')
  } finally {
    await Promise.all([peer.close(),observer.close()])
  }
})

test('协作文档关联外部操作后，刷新仍保留操作声明和正文', async ({page}) => {
  await page.request.post('/api/session', {data:{}})
  const data = {kind:'document', title:'备货', blocks:[{type:'paragraph', text:'清点库存'}]}
  const {id} = await (await page.request.post('/api/compose', {data})).json()
  const path = '/api/rooms/' + id
  await page.goto('/room/' + id)
  await saved(page)
  await menu(page, '空间与项目')
  await button(page,'连接器').click()
  await button(page,'添加操作').click()
  await page.getByLabel('服务地址').fill('https://example.org/items/{id}')
  await page.getByLabel('作品调用的名称').fill('items.get')
  await page.getByLabel('用途').fill('核对库存')
  await button(page,'保存操作').click()
  const savedDeclaration = page.waitForResponse(response => response.request().method() === 'PUT'
    && new URL(response.url()).pathname === path)
  await button(page,'关联到此作品').click()
  await expect(page.getByText(/权限声明已加入/)).toBeVisible()
  expect((await savedDeclaration).ok()).toBe(true)
  await page.reload()
  await expect(editor(page)).toContainText('清点库存')
  const {draft} = await (await page.request.get(path)).json()
  expect(JSON.parse(draft.files['inkflow.json'] || '{}').connections).toContain('items.get')
})

async function previewDraft(page: Page, visitor: Page, data: object, access: 'read' | 'comment') {
  await page.request.post('/api/session', {data:{}})
  const {id, revision} = await (await page.request.post('/api/compose', {data})).json()
  const path = '/api/rooms/' + id
  const {key} = await (await page.request.post(path + '/invite', {data:{access}})).json()
  const joined = visitor.waitForEvent('websocket', socket => socket.url().endsWith('/live'))
    .then(socket => socket.waitForEvent('framereceived'))
  await visitor.goto('/room/' + id + '#edit=' + key)
  await joined
  return async (change: object) => {
    const result = await page.request.patch(path + '/composition', {data:{revision, changes:[change]}})
    expect(result.ok()).toBe(true)
  }
}

test('助手插入新待办，评论者保留交互块输入，新待办保持只读', async ({page,browser}) => {
  const visitor = await browser.newPage()
  try {
    const patch = await previewDraft(page, visitor, {
      title:'露营预算', kind:'document', blocks:[
        {type:'paragraph',text:'租用帐篷'},
        {type:'embed',html:'<label>人数<input value="1"></label>',height:100},
      ],
    }, 'comment')
    const count = visitor.frameLocator('iframe').getByLabel('人数')
    await count.fill('8')
    await patch({op:'splice', index:1, deleteCount:0, blocks:[{type:'task',text:'确认车位'}]})
    const task = viewer(visitor).getByRole('checkbox',{name:'确认车位'})
    await expect(task).toBeDisabled()
    await expect(count).toHaveValue('8')
  } finally { await visitor.close() }
})

test('白板读者平移和缩放后收到新内容，原有便签位置与视图比例保持不变', async ({page,browser}) => {
  const visitor = await browser.newPage()
  try {
    const patch = await previewDraft(page, visitor, {
      title:'园区地图', kind:'board', shapes:[
        {id:'pool', type:'note', x:320, y:280, text:'水池'},
        {id:'east', type:'note', x:640, y:280, text:'东门'},
      ],
    }, 'read')
    const pool = visitor.getByText('水池',{exact:true})
    await expect(pool).toBeVisible()
    await button(visitor,'放大').click()
    await visitor.mouse.move(675, 550)
    await visitor.mouse.down()
    await visitor.mouse.move(800, 625, {steps:5})
    await visitor.mouse.up()
    const zoom = button(visitor,'实际大小')
    const level = await zoom.innerText()
    const original = (await pool.boundingBox())!
    await patch({op:'update', id:'east', changes:{text:'东门维修中'}})
    await expect(visitor.getByText('东门维修中',{exact:true})).toBeVisible()
    await expect(zoom).toHaveText(level)
    const next = (await pool.boundingBox())!
    expect(next.x).toBeCloseTo(original.x)
    expect(next.y).toBeCloseTo(original.y)
  } finally { await visitor.close() }
})

test('断网期间从作品设置下载草稿，副本包含本机刚写的内容', async ({page}) => {
  await page.request.post('/api/session', {data:{}})
  const data = {kind:'document', title:'考察记录', blocks:[{type:'paragraph', text:'北桥'}]}
  const {id} = await (await page.request.post('/api/compose', {data})).json()
  await page.goto('/room/' + id)
  await saved(page)
  await page.context().setOffline(true)
  try {
    await expect(page.getByRole('status').filter({hasText:'连接中断'})).toBeVisible()
    await editor(page).click()
    await page.keyboard.insertText('临时封闭')
    await menu(page, '设置')
    const [copy] = await Promise.all([page.waitForEvent('download'),button(page,'下载草稿').click()])
    const project = JSON.parse(readFileSync(await copy.path(),'utf8'))
    expect(JSON.stringify(describeNative(project))).toContain('临时封闭')
  } finally {
    await page.context().setOffline(false)
  }
  await saved(page)
  await page.reload()
  await expect(editor(page)).toContainText('临时封闭')
})
