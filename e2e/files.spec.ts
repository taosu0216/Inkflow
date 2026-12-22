import { readFile } from 'node:fs/promises'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
type Source = { name: string; type?: string; data: Buffer }

/** A small PDF with one line per page. Without an embedded font, Chinese needs the character maps of the reader. */
function pdf(pages: string[], { chinese = false, locked = false } = {}) {
  const font = chinese ? '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [4 0 R] >>'
    : '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', font,
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 5 0 R >>',
    '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 80 >>']
  const kids = pages.map((line, index) => {
    const written = chinese ? '<' + Array.from(line, char => char.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>' : '(' + line + ')'
    const stream = 'BT /F 28 Tf 60 740 Td ' + written + ' Tj ET 60 700 200 6 re f'
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 3 0 R >> >> /Contents ' + (7 + index * 2) + ' 0 R >>',
      '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream')
    return (6 + index * 2) + ' 0 R'
  })
  objects[1] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>'
  let text = '%PDF-1.7\n'
  const offsets = objects.map((body, index) => { const at = text.length; text += (index + 1) + ' 0 obj\n' + body + '\nendobj\n'; return at })
  const start = text.length, zeros = '0'.repeat(64)
  text += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + offsets.map(at => String(at).padStart(10, '0') + ' 00000 n \n').join('')
  text += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R' + (locked ? ' /Encrypt << /Filter /Standard /V 1 /R 2 /O <' + zeros + '> /U <' + zeros + '> /P -4 >> /ID [<00> <00>]' : '') + ' >>\nstartxref\n' + start + '\n%%EOF\n'
  return Buffer.from(text, 'latin1')
}

async function setup(page: Page, blocks: object[] = [{ type: 'paragraph', text: '开头' }]) {
  await page.request.post('/api/session', { data: {} })
  const response = await page.request.post('/api/compose', { data: { title: '文件', kind: 'document', blocks } })
  expect(response.ok()).toBe(true)
  const id = (await response.json()).id as string
  await page.goto('/room/' + id)
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  return id
}
const body = (page: Page) => page.getByRole('textbox', { name: '文档正文' })
const card = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const sources = (files: Source[]) => files.map(file => ({ name: file.name, type: file.type ?? '', data: file.data.toString('base64') }))

/** Hands files to the editor as the system clipboard or a drag would. */
async function give(page: Page, how: 'paste' | 'drop', files: Source[], html?: string) {
  await body(page).evaluate((node, { how, files, html }) => {
    const data = new DataTransfer()
    for (const file of files) data.items.add(new File([Uint8Array.from(atob(file.data), char => char.charCodeAt(0))], file.name, { type: file.type }))
    if (html) data.setData('text/html', html)
    const box = node.getBoundingClientRect()
    node.dispatchEvent(how === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
      : new DragEvent('drop', { dataTransfer: data, clientX: box.left + 60, clientY: box.top + 80, bubbles: true, cancelable: true }))
  }, { how, files: sources(files), html })
}
/** A new paragraph at the end, with the caret in it. */
async function toEnd(page: Page) {
  await body(page).locator('> p').last().click()
  await page.keyboard.press('End')
}
const blocks = async (page: Page, id: string) => (await (await page.request.get('/api/rooms/' + id + '/composition')).json()).composition.blocks
const types = async (page: Page, id: string) => (await blocks(page, id)).map((block: { type: string }) => block.type)
async function playing(page: Page, name: string) {
  const video = card(page, name).locator('video')
  await video.scrollIntoViewIfNeeded()
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.readyState)).toBeGreaterThan(0)
  await video.evaluate(async (node: HTMLVideoElement) => { node.muted = true; await node.play() })
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.currentTime)).toBeGreaterThan(.2)
}
async function publish(page: Page, id: string) {
  const { revision } = await (await page.request.get('/api/rooms/' + id + '/composition')).json()
  expect((await page.request.post('/api/rooms/' + id + '/publish', { data: { revision } })).ok()).toBe(true)
  return revision as number
}
async function visitor(browser: Browser, id: string, width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage()
  await page.goto('/p/' + id)
  return page
}

test('读者自己确认导出，取消不下载，保留中文和二进制内容',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const html=`<label>我的备注<input value="海风"></label>
    <button onclick="exportFile('我的路线.csv', '行程,备注\\n海岸,' + document.querySelector('input').value)">导出表格</button>
    <button onclick="exportFile('海边.png', new Uint8Array([137,80,78,71,13,10,26,10]))">保存图片</button>
    <button onclick="exportFile('日志.txt',new Blob(['123']).slice())">保存文本</button>
    <button onclick="exportFile('../行程.csv','越界')">错误文件名</button>
    <button onclick="exportFile('照片.jpg',new Uint8Array(4194305))">过大</button><output></output>
    <script>async function exportFile(name,value){
      const result=document.querySelector('output')
      try{await inkflow.download(name,value); result.value='已请求'}
      catch(error){result.value=error.code}
    }
    exportFile('不该自动下载.txt','未点击')
    </script>`
  const files={'index.html':html}
  await page.request.post('/api/session',{data:{}})
  const res=await page.request.post('/api/rooms',{data:{kind:'html',title:'行程',files}})
  const {id,revision}=await res.json()
  const url='/api/rooms/'+id
  expect((await page.request.post(url+'/publish',{data:{revision}})).ok()).toBe(true)
  const started:string[]=[]
  page.on('download',d=>started.push(d.suggestedFilename()))
  try{
    await page.goto('/p/'+id)
    const app=page.frameLocator('iframe')
    const click=(name:string)=>app.getByRole('button',{name,exact:true}).click()
    const dialog=page.getByRole('dialog',{name:'下载作品生成的文件'})
    await expect(app.locator('output')).toHaveText('forbidden')
    await expect(dialog).toHaveCount(0)
    await click('错误文件名')
    await expect(app.locator('output')).toHaveText('invalid_command')
    await click('过大')
    await expect(app.locator('output')).toHaveText('limit_exceeded')
    await click('导出表格')
    await expect(dialog).toContainText('我的路线.csv')
    await dialog.getByRole('button',{name:'取消'}).click()
    await expect(dialog).toHaveCount(0)
    expect(started).toHaveLength(0)
    await app.getByLabel('我的备注').fill('想坐电车')
    const download=async(button:string,filename:string)=>{
      const trigger=app.getByRole('button',{name:button,exact:true})
      // Chrome can complete a download before the embedded page receives pointer
      // events again. Verify the pointer reached the button before a single click.
      await expect.poll(async()=>{
        await trigger.hover()
        return trigger.evaluate(el=>el.matches(':hover'))
      }).toBe(true)
      await trigger.click()
      await expect(dialog).toContainText(filename)
      const [result]=await Promise.all([page.waitForEvent('download'),dialog.getByRole('button',{name:'确认下载'}).click()])
      await expect(dialog).toHaveCount(0)
      expect(result.suggestedFilename()).toBe(filename)
      return readFile(await result.path())
    }
    expect((await download('导出表格','我的路线.csv')).toString()).toEqual('行程,备注\n海岸,想坐电车')
    expect([...await download('保存图片','海边.png')]).toEqual([137,80,78,71,13,10,26,10])
    expect((await download('保存文本','日志.txt')).toString()).toEqual('123')
    expect(started).toHaveLength(3)
  }finally{
    await page.request.post(url+'/unpublish',{data:{revision}})
  }
})

test('粘贴截图和网页里的图片得到图片块，从文档软件复制的内容仍按文字处理', async ({ page }) => {
  const id = await setup(page)
  await toEnd(page)
  await give(page, 'paste', [{ name: 'image.png', type: 'image/png', data: png }])
  await expect(page.getByRole('img', { name: '图片' })).toBeVisible()
  await give(page, 'paste', [{ name: 'photo.png', type: 'image/png', data: png }], '<meta charset="utf-8"><img src="https://example.org/photo.png" alt="海边">')
  await expect(page.getByRole('img', { name: 'photo' })).toBeVisible()
  await give(page, 'paste', [{ name: 'snapshot.png', type: 'image/png', data: png }], '<html><body><table><tr><td>报价单</td></tr></table></body></html>')
  await expect(body(page)).toContainText('报价单')
  await give(page, 'paste', [{ name: 'word.png', type: 'image/png', data: png }], '<p>周会记录</p><img src="file:///tmp/a.png">')
  await expect(body(page)).toContainText('周会记录')
  await expect(page.locator('.ink-image img')).toHaveCount(2)
})

test('一次放进多个文件时按顺序插入，上传期间可以接着打字，失败的单独说明', async ({ page }) => {
  const id = await setup(page)
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets', async route => { await held; await route.continue() })
  await toEnd(page)
  await page.keyboard.press('Enter')
  await give(page, 'paste', [{ name: '一.txt', data: Buffer.from('first') }, { name: '二.txt', data: Buffer.from('second') }, { name: '空.txt', data: Buffer.alloc(0) }])
  await expect(page.getByRole('status').filter({ hasText: '正在上传' })).toContainText('一.txt')
  await page.keyboard.type('上传时写的话')
  release()
  await expect(card(page, '二.txt')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '空.txt' })).toContainText('这是空文件')
  await expect.poll(() => types(page, id)).toEqual(['paragraph', 'file', 'file', 'paragraph'])
  expect((await blocks(page, id)).map((block: { name?: string }) => block.name)).toEqual([undefined, '一.txt', '二.txt', undefined])
  await page.getByRole('button', { name: '知道了' }).click()
  // A file over the limit says which one, and the others still go in.
  await body(page).evaluate(node => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(25 * 1024 * 1024 + 1)], '大视频.mp4'))
    data.items.add(new File(['ok'], '三.txt'))
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(card(page, '三.txt')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '大视频.mp4' })).toContainText('超过 25 MiB')
})

test('粘贴 PDF 后在页面里看到文字，中文不靠内嵌字体，翻页缩放都能用，不请求外部地址', async ({ page }) => {
  const outside: string[] = []
  page.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== '127.0.0.1') outside.push(request.url()) })
  const scripts: string[] = []
  page.on('request', request => scripts.push(request.url()))
  await setup(page)
  expect(scripts.filter(url => /pdf/i.test(url))).toEqual([])
  await toEnd(page)
  await give(page, 'paste', [{ name: '方案.pdf', type: 'application/pdf', data: pdf(['Hello inkFlow', 'Second page', 'Third page']) }])
  const file = card(page, '方案.pdf'), layer = file.locator('.textLayer').first()
  await expect(layer).toContainText('Hello inkFlow')
  await expect.poll(() => file.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 0 && value < 100))).toBe(true)
  await file.getByRole('button', { name: '下一页' }).click()
  await expect(file.getByLabel('页码')).toHaveValue('2')
  await file.getByLabel('页码').fill('3')
  await file.getByLabel('页码').press('Enter')
  await expect(file.getByRole('group', { name: '第 3 页' })).toContainText('Third page')
  const width = () => file.getByRole('group', { name: '第 1 页' }).evaluate(node => node.getBoundingClientRect().width)
  const before = await width()
  await file.getByRole('button', { name: '放大' }).click()
  await expect.poll(width).toBeGreaterThan(before)
  // Dragging over the words selects them for copying, and does not drag the block away.
  await file.getByTitle('适合宽度').click()
  await file.getByLabel('页码').fill('1')
  await file.getByLabel('页码').press('Enter')
  const words = layer.locator('span').first()
  await expect(words).toHaveText('Hello inkFlow')
  const box = (await words.boundingBox())!
  await page.mouse.move(box.x + 1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width + 4, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.keyboard.press('ControlOrMeta+C')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Hello inkFlow')
  await toEnd(page)
  await give(page, 'paste', [{ name: '合同.pdf', data: pdf(['中文内容可以显示'], { chinese: true }) }])
  await card(page, '合同.pdf').scrollIntoViewIfNeeded()
  await expect(card(page, '合同.pdf').locator('.textLayer')).toContainText('中文内容可以显示')
  await toEnd(page)
  await give(page, 'paste', [{ name: '加密.pdf', data: pdf(['x'], { locked: true }) }, { name: '坏的.pdf', data: Buffer.from('%PDF-1.7\nbroken') }])
  await card(page, '加密.pdf').scrollIntoViewIfNeeded()
  await expect(card(page, '加密.pdf')).toContainText('设了密码')
  await card(page, '坏的.pdf').scrollIntoViewIfNeeded()
  await expect(card(page, '坏的.pdf')).toContainText('已经损坏')
  await expect(card(page, '坏的.pdf').getByRole('button', { name: '下载' })).toBeVisible()
  expect(outside).toEqual([])
})

test('拖入视频能直接播放，受邀的人用限时地址播放，撤销后失效', async ({ page, browser }) => {
  const id = await setup(page)
  // The first request of the player fails, as an expired address would. It asks once more.
  await page.route('**/assets/*-webm*', route => route.fulfill({ status: 403 }), { times: 1 })
  await give(page, 'drop', [{ name: '演示.webm', type: 'video/webm', data: await readFile('e2e/fixtures/clip.webm') }])
  await toEnd(page)
  await give(page, 'drop', [{ name: '演示.mp4', type: 'video/mp4', data: await readFile('e2e/fixtures/clip.mp4') }])
  await playing(page, '演示.webm')
  await playing(page, '演示.mp4')
  await expect(card(page, '演示.mp4').locator('video')).toHaveAttribute('playsinline', '')
  const { key, inviteId } = await (await page.request.post('/api/rooms/' + id + '/invite', { data: { access: 'comment' } })).json()
  const peer = await (await browser.newContext()).newPage()
  try {
    await peer.goto('/room/' + id + '#edit=' + key)
    await playing(peer, '演示.webm')
    const address = (await card(peer, '演示.webm').locator('video').getAttribute('src'))!.split('#')[0]
    expect(address).toContain('?t=')
    expect((await peer.request.get(address)).status()).toBe(200)
    await page.request.delete('/api/rooms/' + id + '/invite/' + inviteId)
    expect((await peer.request.get(address)).status()).toBe(403)
  } finally { await peer.context().close() }
  // Let go beside the text, a file goes to the end, above the empty line, and the page stays.
  await page.locator('.ink-page').evaluate(node => {
    const data = new DataTransfer()
    data.items.add(new File(['beside'], '页边.txt'))
    node.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  })
  await expect(card(page, '页边.txt')).toBeVisible()
  await expect.poll(async () => (await blocks(page, id)).slice(-2).map((block: { type: string; name?: string }) => block.name ?? block.type)).toEqual(['页边.txt', 'paragraph'])
})

test('表格、Markdown、JSON、代码和压缩包各有合适的样子', async ({ page }) => {
  await setup(page)
  await toEnd(page)
  const zip = Buffer.from(zipSync({ 'a.txt': strToU8('a') }))
  const rows = Array.from({ length: 620 }, (_, index) => '商品' + index + ',"' + index + ',00"').join('\n')
  await give(page, 'paste', [
    { name: '清单.csv', data: Buffer.from('名称,价格\n' + rows) },
    { name: '说明.md', data: Buffer.from('# 使用说明\n\n- [x] 已完成\n\n<img src=x onerror="window.broken=1"><script>window.broken=1</script>\n\n[点我](javascript:window.broken=1) [官网](https://example.org)') },
    { name: '配置.json', data: Buffer.from('{"name":"inkFlow","list":[1,2]}') },
    { name: '脚本.py', data: Buffer.from('def add(a, b):\n    return a + b\n') },
    { name: '页面.html', data: Buffer.from('<script>window.broken=1</script>') },
    { name: '资料.zip', data: zip },
  ])
  const table = card(page, '清单.csv')
  await table.scrollIntoViewIfNeeded()
  await expect(table.getByRole('columnheader', { name: '价格' })).toBeVisible()
  await expect(table).toContainText('共 620 行，显示前 500 行')
  await expect(table.getByRole('row')).toHaveCount(501)
  const note = card(page, '说明.md')
  await note.scrollIntoViewIfNeeded()
  await expect(note.getByRole('heading', { name: '使用说明' })).toBeVisible()
  await expect(note.getByRole('link', { name: '官网' })).toHaveAttribute('rel', /noopener/)
  await note.getByText('点我').click()
  await card(page, '配置.json').scrollIntoViewIfNeeded()
  await expect(card(page, '配置.json').locator('code')).toContainText('"name": "inkFlow"')
  const code = card(page, '脚本.py')
  await code.scrollIntoViewIfNeeded()
  await expect(code.locator('.hljs-keyword').first()).toHaveText('def')
  await expect(code.locator('pre').first()).toHaveText('1\n2')
  await code.getByRole('button', { name: '收起' }).click()
  await expect(code.locator('code')).toHaveCount(0)
  await code.getByRole('button', { name: '展开' }).click()
  await code.getByRole('button', { name: '全屏查看' }).click()
  await expect(page.getByRole('dialog', { name: '脚本.py' }).locator('code')).toContainText('return a + b')
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await card(page, '页面.html').scrollIntoViewIfNeeded()
  await expect(card(page, '页面.html').locator('code')).toContainText('<script>window.broken=1</script>')
  expect(await page.evaluate(() => (window as unknown as { broken?: number }).broken)).toBeUndefined()
  const archive = card(page, '资料.zip')
  await expect(archive).toContainText(zip.length + ' B')
  await expect(archive.getByRole('button', { name: '全屏查看' })).toHaveCount(0)
  const [download] = await Promise.all([page.waitForEvent('download'), archive.getByRole('button', { name: '下载' }).click()])
  expect(download.suggestedFilename()).toBe('资料.zip')
  expect(await readFile(await download.path())).toEqual(zip)
})

test('公开页的读者能看图片、视频和 PDF，手机上不横向滚动，复制并编辑带走文件', async ({ page, browser }) => {
  const id = await setup(page)
  await toEnd(page)
  await give(page, 'paste', [{ name: '图.png', type: 'image/png', data: png }, { name: '演示.webm', data: await readFile('e2e/fixtures/clip.webm') },
    { name: '一个名字非常非常长的方案说明文件第二版终稿.pdf', data: pdf(['For readers']) }, { name: '记录.txt', data: Buffer.from('a long line '.repeat(40)) }])
  await expect(card(page, '记录.txt')).toBeVisible()
  const revision = await publish(page, id)
  const reader = await visitor(browser, id, 390)
  try {
    await expect(reader.getByRole('img', { name: '图' })).toBeVisible()
    await playing(reader, '演示.webm')
    expect(await card(reader, '演示.webm').locator('video').getAttribute('src')).toMatch(/^\/api\/p\//)
    const file = card(reader, '一个名字非常非常长的方案说明文件第二版终稿.pdf')
    await file.scrollIntoViewIfNeeded()
    await expect(file.locator('.textLayer')).toContainText('For readers')
    await expect(file.getByRole('button', { name: '下载' })).toBeInViewport()
    expect(await reader.evaluate(() => [...document.querySelectorAll('.ink-attach')].every(node => node.getBoundingClientRect().right <= innerWidth))).toBe(true)
    await reader.getByRole('button', { name: '复制并编辑' }).click()
    await reader.getByRole('button', { name: '创建并打开' }).click()
    await expect(reader).toHaveURL(/\/room\//)
    await expect(reader.getByRole('img', { name: '图' })).toBeVisible()
    await playing(reader, '演示.webm')
  } finally {
    await reader.context().close()
    await page.request.post('/api/rooms/' + id + '/unpublish', { data: { revision } })
  }
})
