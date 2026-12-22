import { expect, test, type Browser, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const gallery = { type: 'gallery', id: 'layout', question: '设置页用哪种布局？', recommend: 'side', height: 120, options: [
  { id: 'side', label: '左侧导航', html: '<b>侧栏</b>' }, { id: 'tabs', label: '顶部标签', text: '标签放在上面' }] }
const claim = { type: 'check', id: 'match', claim: '页面和选定的布局一致', by: 'person', design: 'layout', after: { text: '实际做成了标签' } }

async function setup(page: Page, blocks: object[], title = '评审') {
  await page.request.post('/api/session', { data: {} })
  const response = await page.request.post('/api/compose', { data: { title, kind: 'document', blocks } })
  expect(response.ok()).toBe(true)
  return (await response.json()).id as string
}
async function invite(page: Page, browser: Browser, id: string, access: string) {
  const { key } = await (await page.request.post('/api/rooms/' + id + '/invite', { data: { access } })).json()
  const peer = await browser.newPage()
  await peer.goto('/room/' + id + '#edit=' + key)
  return peer
}
const feedback = async (page: Page, id: string) => (await page.request.get('/api/rooms/' + id + '/feedback')).json()

test('只能评论的人选方案、改表格、驳回验收并一起提交，作者的窗口随即看到', async ({ page, browser }) => {
  const id = await setup(page, [{ type: 'paragraph', text: [{ text: '频率：' }, { choice: { id: 'freq', options: ['每天', '每周'] } }] }, gallery, claim,
    { type: 'records', id: 'todo', columns: [{ id: 'name', label: '事项', type: 'text' }, { id: 'days', label: '天数', type: 'number', editable: true, total: 'sum' }], rows: [{ id: 'a', name: '登录', days: 2 }, { id: 'b', name: '搜索', days: 3 }] }])
  await page.goto('/room/' + id)
  const peer = await invite(page, browser, id, 'comment')
  try {
    const bar = peer.getByRole('form', { name: '评审' })
    await expect(bar).toContainText('还有 3 项等你判断')
    await expect(button(bar.page(), '提交给助手')).toHaveCount(0)
    await peer.getByRole('radio', { name: '顶部标签' }).click()
    await expect(page.getByRole('radio', { name: '顶部标签' })).toBeChecked()
    await expect(peer.getByRole('group', { name: claim.claim })).toContainText('选定的设计 · 顶部标签')
    await button(peer, '待选择').click()
    await peer.getByRole('group', { name: '选项' }).getByRole('button', { name: '每周' }).click()
    await expect(button(peer, '已选：每周')).toBeVisible()
    await peer.getByRole('group', { name: claim.claim }).getByRole('button', { name: '驳回' }).click()
    await peer.getByLabel('哪里不对').fill('间距太大')
    await peer.getByLabel('哪里不对').press('Enter')
    await expect(peer.getByRole('group', { name: claim.claim })).toContainText('已驳回')
    await peer.getByRole('button', { name: '天数，登录，2，点击修改' }).click()
    await peer.getByLabel('天数，登录').fill('五')
    await peer.getByLabel('天数，登录').press('Enter')
    await expect(peer.getByRole('alert')).toContainText('请填写数字')
    await peer.getByLabel('天数，登录').fill('5')
    await peer.getByLabel('天数，登录').press('Enter')
    await expect(peer.locator('tfoot')).toContainText('合计 8')
    await expect(page.locator('tfoot')).toContainText('合计 8')
    await expect(bar).toContainText('4 项新的选择')
    await button(peer, '补充说明').click()
    await peer.getByRole('textbox', { name: '补充说明' }).fill('先改间距')
    await button(peer, '提交给助手').click()
    await expect(bar).toContainText('已提交，等助手读取')
    expect((await feedback(page, id)).rounds).toMatchObject([{ note: '先改间距', entries: [{ value: 'tabs' }, { value: '每周' }, { value: { result: 'reject' }, note: '间距太大' }, { value: 5 }] }])
    await button(peer, '撤回').click()
    await expect(bar).toContainText('4 项新的选择')
    await button(peer, '提交给助手').click()
    await expect(bar).toContainText('已提交')
    await page.request.patch('/api/rooms/' + id + '/feedback/2', { data: { received: true } })
    await expect(bar).toContainText('已收到')
    await expect(button(peer, '撤回')).toHaveCount(0)

    // New evidence asks for a new judgement. The old verdict must not cover it.
    const { revision } = await (await page.request.get('/api/rooms/' + id + '/composition')).json()
    await page.request.patch('/api/rooms/' + id + '/composition', { data: { revision, changes: [{ op: 'splice', index: 2, deleteCount: 1, blocks: [{ ...claim, after: { text: '间距改小了' } }] }] } })
    await expect(peer.getByRole('group', { name: claim.claim })).toContainText('内容更新了，请重新看')
    await peer.getByRole('group', { name: claim.claim }).getByRole('button', { name: '通过' }).click()
    await expect(peer.getByRole('group', { name: claim.claim })).toContainText('已通过')
  } finally { await peer.close() }
})

test('选择题：编辑者的答案写进正文可撤销，评论者的答案只进反馈记录，助手读到当前这一个', async ({ page, browser }) => {
  const id = await setup(page, [{ type: 'paragraph', text: [{ text: '出发：' }, { choice: { id: 'time', options: ['早上', '下午', '晚上'] } }] }])
  await page.goto('/room/' + id)
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  const peer = await invite(page, browser, id, 'comment')
  const pick = async (who: Page, from: string, to: string) => {
    await button(who, from).click()
    await who.getByRole('group', { name: '选项' }).getByRole('button', { name: to }).click()
  }
  const written = async () => JSON.stringify((await (await page.request.get('/api/rooms/' + id + '/composition')).json()).composition.blocks)
  const sent = async () => (await feedback(page, id)).rounds.at(-1)?.entries
  try {
    const bar = page.getByRole('form', { name: '评审' })
    await pick(page, '待选择', '早上')
    await expect.poll(written).toContain('"answer":"早上"')
    await pick(page, '已选：早上', '下午')
    await expect(button(peer, '已选：下午')).toBeVisible()
    await button(page, '撤销').click()
    await expect(button(page, '已选：早上')).toBeVisible()
    await expect(button(peer, '已选：早上')).toBeVisible()
    await button(page, '提交给助手').click()
    await expect.poll(sent).toMatchObject([{ target: 'time', value: '早上' }])

    await pick(peer, '已选：早上', '晚上')
    await expect(button(page, '已选：晚上')).toBeVisible()
    expect(await written()).toContain('"answer":"早上"')
    await button(peer, '提交给助手').click()
    await expect.poll(sent).toMatchObject([{ target: 'time', value: '晚上' }])
    // Submitting must not bring back the older words in the text.
    await expect(bar).toContainText('已提交')
    await expect(button(page, '已选：晚上')).toBeVisible()
    await expect(button(peer, '已选：晚上')).toBeVisible()
  } finally { await peer.close() }
})

test('选了又撤销、助手还没听说的答案不用提交', async ({ page }) => {
  const id = await setup(page, [{ type: 'paragraph', text: [{ choice: { id: 'time', options: ['早上', '下午'] } }] }])
  await page.goto('/room/' + id)
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  await button(page, '待选择').click()
  await page.getByRole('group', { name: '选项' }).getByRole('button', { name: '下午' }).click()
  await expect(button(page, '提交给助手')).toBeVisible()
  await button(page, '撤销').click()
  await expect(button(page, '待选择')).toBeVisible()
  await expect(button(page, '提交给助手')).toHaveCount(0)
  // An agent or script that submits anyway must not receive the withdrawn answer.
  expect((await page.request.post('/api/rooms/' + id + '/feedback', { data: {} })).status()).toBe(400)
  expect(await feedback(page, id)).toEqual({ entries: [], rounds: [] })
})

test('只读的人看得到结果但不能选，读者的公开页没有选择按钮', async ({ page, browser }) => {
  const id = await setup(page, [gallery, claim])
  await page.request.put('/api/rooms/' + id + '/feedback', { data: { target: 'layout', kind: 'pick', value: 'side' } })
  await page.request.post('/api/rooms/' + id + '/publish', { data: { revision: 1 } })
  const peer = await invite(page, browser, id, 'read')
  try {
    await expect(peer.locator('.ink-option[data-picked]')).toContainText('左侧导航')
    await expect(peer.getByRole('radio')).toHaveCount(0)
    await expect(button(peer, '通过')).toHaveCount(0)
    await peer.goto('/p/' + id)
    await expect(peer.getByText('标签放在上面')).toBeVisible()
    await expect(peer.getByRole('radio')).toHaveCount(0)
    await expect(peer.getByRole('form', { name: '评审' })).toHaveCount(0)
  } finally { await peer.close() }
})

test('作者粘贴和选择图片，评论者与读者都能看到', async ({ page, browser }) => {
  const id = await setup(page, [{ type: 'paragraph', text: '看图' }])
  await page.goto('/room/' + id)
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: '文档正文' }).getByText('看图').click()
  await page.evaluate(bytes => {
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(bytes)], '首页.png', { type: 'image/png' }))
    document.querySelector('.tiptap')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, [...png])
  await expect(page.getByRole('img', { name: '首页' })).toBeVisible()
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  await page.keyboard.type('/tupian')
  await page.keyboard.press('Enter')
  await page.locator('input[type="file"][accept*="image/png"]').setInputFiles({ name: '假的.png', mimeType: 'image/png', buffer: Buffer.from('<svg/>') })
  // The name and the declared type say PNG. The bytes are markup, so it arrives as a text file and nothing runs.
  await expect(page.getByRole('group', { name: '假的.png' }).locator('code')).toHaveText('<svg/>')
  const { revision, composition } = await (await page.request.get('/api/rooms/' + id + '/composition')).json()
  expect(composition.blocks.filter((block: { type: string }) => block.type === 'image')).toHaveLength(1)
  await page.request.post('/api/rooms/' + id + '/publish', { data: { revision } })
  const peer = await invite(page, browser, id, 'comment')
  try {
    const loaded = () => peer.getByRole('img', { name: '首页' }).evaluate(node => (node as HTMLImageElement).naturalWidth)
    await expect.poll(loaded).toBe(1)
    await peer.goto('/p/' + id)
    await expect.poll(loaded).toBe(1)
  } finally { await peer.close() }
})

test('网页评论跟着元素移动，元素被换掉后不会指向别处', async ({ page }) => {
  await page.request.post('/api/session', { data: {} })
  const html = (body: string) => ({ title: '页面', kind: 'html', files: { 'index.html': '<style>body{margin:0}button{display:block;margin:20px;height:40px}</style>' + body } })
  const { id } = await (await page.request.post('/api/rooms', { data: html('<button>保存</button><button>取消</button>') })).json()
  await page.goto('/room/' + id)
  const frame = page.frameLocator('iframe[title="作品预览"]')
  const target = await frame.getByRole('button', { name: '取消' }).boundingBox()
  await button(page, '展开 inkFlow 菜单').click()
  await button(page, '评论').click()
  await button(page, '标记位置').click()
  await page.mouse.click(target!.x + target!.width / 2, target!.y + target!.height / 2)
  await page.getByLabel('评论内容').fill('这个按钮不明显')
  await button(page, '发送').click()
  await expect(page.getByRole('article').getByRole('blockquote')).toHaveText('取消')
  const pin = page.locator('.if-pin')
  await expect(pin).toBeVisible()
  const save = async (revision: number, body: string) => expect((await page.request.put('/api/rooms/' + id, { data: { revision, draft: html(body) } })).ok()).toBe(true)
  await save(1, '<h1 style="height:200px;margin:0">新标题</h1><button>取消</button><button>保存</button>')
  await expect(frame.getByText('新标题')).toBeVisible()
  await expect.poll(async () => {
    const [box, at] = [await frame.getByRole('button', { name: '取消' }).boundingBox(), await pin.boundingBox()]
    return !!box && !!at && Math.abs(box.y + box.height / 2 - (at.y + at.height / 2)) < 30
  }).toBe(true)
  await save(2, '<h1>新标题</h1><button>保存</button><button>删除</button>')
  await expect(frame.getByRole('button', { name: '删除' })).toBeVisible()
  await expect(pin).toHaveCount(0)
  await expect(page.getByRole('article')).toContainText('原内容已删除或替换')
})

test('评审者调好的数值在助手改写网页后还在，并随评审提交', async ({ page }) => {
  await page.request.post('/api/session', { data: {} })
  const html = (label: string) => ({ title: '弹簧', kind: 'html', files: { 'index.html': `<label>${label}<input type="range" min="0" max="10" value="3"></label><output></output><script>
    const input = document.querySelector('input'), show = () => { document.querySelector('output').textContent = input.value }
    inkflow.values.get('stiffness').then(value => { if (value !== null) input.value = value; show() })
    input.onchange = () => { show(); inkflow.values.set('stiffness', Number(input.value)) }</script>` } })
  const { id } = await (await page.request.post('/api/rooms', { data: html('硬度') })).json()
  await page.goto('/room/' + id)
  const frame = page.frameLocator('iframe[title="作品预览"]')
  await expect(frame.locator('output')).toHaveText('3')
  await frame.getByRole('slider').fill('8')
  await expect(page.getByRole('form', { name: '评审' })).toContainText('1 项新的选择')
  await page.request.put('/api/rooms/' + id, { data: { revision: 1, draft: html('弹簧硬度') } })
  await expect(frame.getByText('弹簧硬度')).toBeVisible()
  await expect(frame.locator('output')).toHaveText('8')
  await button(page, '提交给助手').click()
  await expect.poll(async () => (await feedback(page, id)).rounds.at(-1)?.entries).toMatchObject([{ target: 'page/stiffness', value: 8 }])
})

test('文档按标题放映，备注只出现在演讲者窗口', async ({ page, browser }) => {
  const id = await setup(page, [{ type: 'heading', level: 1, text: '开场' }, { type: 'paragraph', text: '第一页内容' }, { type: 'notes', text: '先问候大家' },
    { type: 'heading', level: 2, text: '数据' }, { type: 'chart', id: 'c', title: '访问', form: 'bar', x: ['一', '二'], series: [{ name: '次数', values: [2, 5] }] }, { type: 'divider' }, { type: 'paragraph', text: '最后一页' }])
  await page.goto('/room/' + id)
  await expect(page.getByText('先问候大家')).toBeVisible()
  await button(page, '展开 inkFlow 菜单').click()
  await button(page, '演示').click()
  const deck = page.getByRole('toolbar', { name: '放映' })
  await expect(deck.getByRole('status')).toHaveText('1 / 3')
  await expect(page.getByText('先问候大家')).toBeHidden()
  await expect(page.getByRole('heading', { name: '数据' })).toBeHidden()
  const [speaker] = await Promise.all([page.waitForEvent('popup'), button(page, '演讲者视图').click()])
  await expect(speaker.getByText('先问候大家')).toBeVisible()
  await speaker.getByRole('button', { name: '下一页', exact: true }).click()
  await expect(page.getByRole('heading', { name: '数据' })).toBeVisible()
  await expect(page.getByText('第一页内容')).toBeHidden()
  await expect(speaker.getByText('这一页没有备注。')).toBeVisible()
  await page.bringToFront()
  await page.keyboard.press('End')
  await expect(deck.getByRole('status')).toHaveText('3 / 3')
  await expect(page.getByText('最后一页')).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByText('第一页内容')).toBeVisible()
  await expect(page.getByText('先问候大家')).toBeHidden()
  await page.emulateMedia({ media: 'screen' })
  await button(page, '退出演示').click()
  await expect(page.getByRole('heading', { name: '开场' })).toBeVisible()
  await page.request.post('/api/rooms/' + id + '/publish', { data: { revision: 1 } })
  const reader = await browser.newPage()
  try {
    await reader.goto('/p/' + id)
    await expect(reader.getByText('最后一页')).toBeVisible()
    await expect(reader.getByText('先问候大家')).toBeHidden()
    expect(await (await reader.request.get('/p/' + id + '.md')).text()).not.toContain('先问候大家')
  } finally { await reader.close() }
})

test('作者从菜单插入图表，查看每个数值，再改内容', async ({ page }) => {
  const id = await setup(page, [{ type: 'paragraph', text: '' }])
  await page.goto('/room/' + id)
  await page.getByRole('textbox', { name: '文档正文' }).click()
  await page.keyboard.type('/tubiao')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: '插入图表' })
  const fill = (name: string, value: string) => dialog.getByLabel(name, { exact: true }).fill(value)
  await fill('标题（可不填）', '访问')
  await fill('单位（可不填）', '次')
  await dialog.getByText('横轴', { exact: true }).evaluate(node => {
    const data = new DataTransfer()
    data.setData('text/plain', '周\t桌面\t手机\n一\t很多\t800\n二\t1500\t')
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await button(dialog.page(), '插入').click()
  await expect(dialog.getByRole('alert')).toContainText('1 处需要改')
  await expect(dialog.getByText('第 1 行「桌面」要填数字')).toBeVisible()
  await fill('桌面，第 1 行', '1200')
  await button(dialog.page(), '插入').click()
  const chart = page.getByRole('figure', { name: /访问/ })
  // Closing returns the keyboard to the text at once, and the insert focuses it again on the next frame.
  await expect(page.getByRole('textbox', { name: '文档正文' })).toBeFocused()
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await chart.getByRole('img').focus()
  await expect(chart.getByRole('img')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(chart.getByRole('status')).toContainText('1,500次')
  await expect(chart.getByRole('status')).toContainText('无数据')
  await chart.getByRole('button', { name: '看数字' }).click()
  await expect(chart.getByRole('row', { name: '一 1,200次 800次' })).toBeVisible()
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('figure', { name: /访问/ })).toBeVisible()
})

test('按正文找到作品，别人的作品搜不到', async ({ page, browser }) => {
  const word = '一只刚从河对岸飞过来的成年白尾海雕100%_' + Date.now()
  const id = await setup(page, [{ type: 'paragraph', text: '上午在河口看到' + word + '，停了十分钟。' }], '观鸟记录')
  await page.goto('/room/' + id)
  await button(page, '展开 inkFlow 菜单').click()
  await page.getByRole('button', { name: /空间与项目/ }).click()
  await expect(async () => {
    await page.getByLabel('搜索作品').fill('')
    await page.getByLabel('搜索作品').fill(word)
    await expect(page.getByRole('link', { name: /观鸟记录/ })).toContainText(word, { timeout: 1500 })
  }).toPass()
  const other = await browser.newPage()
  try {
    await other.request.post('/api/session', { data: {} })
    expect(await (await other.request.get('/api/rooms?q=' + encodeURIComponent(word))).json()).toEqual({ rooms: [] })
  } finally { await other.close() }
})
