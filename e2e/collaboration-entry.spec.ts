import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function create(page: Page, kind: 'document' | 'board') {
  await page.request.post('/api/session', { data: {} })
  const data = kind === 'document'
    ? { kind, title: '集合通知', blocks: [{ type: 'paragraph', text: '周六在东门集合' }] }
    : { kind, title: '春日观鸟路线与物资清单', shapes: [{ id: 'meet', type: 'note', x: 60, y: 90, text: '东门' }] }
  const { id } = await (await page.request.post('/api/compose', { data })).json()
  await page.goto('/room/' + id)
  await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
  return id
}

test('顶部邀请打开同一份可编辑文档，公开阅读页不跟随草稿更新', async ({ page, browser }) => {
  await create(page, 'document')
  const peer = await browser.newPage()
  const reader = await browser.newPage()
  try {
    await button(page, '邀请协作').click()
    await button(page, '生成邀请链接').click()
    const invite = await page.getByLabel('编辑链接', { exact: true }).inputValue()
    await peer.goto(invite)
    const theirs = peer.getByRole('textbox', { name: '文档正文' })
    await expect(theirs).toBeEditable()
    await button(peer, '可编辑').click()
    await expect(peer.getByLabel('编辑链接', { exact: true })).toHaveValue(invite)
    await expect(button(peer, '生成邀请链接')).toHaveCount(0)
    await button(peer, '关闭面板').click()
    await button(page, '关闭面板').click()
    await button(page, '发布').click()
    await button(page, '确认发布').click()
    const published = await page.getByLabel('公开链接', { exact: true }).inputValue()
    await expect(button(page, '邀请成员一起编辑')).toBeVisible()
    await reader.goto(published)
    await reader.getByText('公开阅读', { exact: true }).click()
    await expect(reader.getByText(/请让作者点/)).toBeVisible()
    await expect(reader.getByRole('textbox', { name: '文档正文' })).toHaveCount(0)
    await expect(button(reader, '邀请协作')).toHaveCount(0)
    await theirs.click()
    await peer.keyboard.insertText('带伞。')
    await expect(page.getByRole('textbox', { name: '文档正文' })).toContainText('带伞。')
    await reader.reload()
    await expect(reader.getByRole('document', { name: '文档正文' })).toHaveText('周六在东门集合')
  } finally {
    await peer.close()
    await reader.close()
  }
})

async function reachable(control: Locator) {
  await expect(control).toBeVisible()
  await expect.poll(() => control.evaluate(node => {
    const rect = node.getBoundingClientRect()
    return rect.x >= 0 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight &&
      node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  })).toBeTruthy()
}

test('访客把发布的文档复制到自己的项目，能邀请同伴续写，原稿与权限保持独立', async ({ page, browser }) => {
  const id = await create(page, 'document')
  const room = '/api/rooms/' + id
  const original = await (await page.request.get(room)).json()
  const files = { ...original.draft.files, 'inkflow.json': JSON.stringify({ collections: {}, connections: ['events'] }) }
  const saved = await page.request.put(room, {
    data: { draft: { ...original.draft, files }, revision: original.revision },
  })
  expect(saved.ok()).toBeTruthy()
  const { revision } = await saved.json()
  expect((await page.request.post(room + '/publish', { data: { revision } })).ok()).toBeTruthy()
  const viewer = await browser.newPage({ viewport: { width: 375, height: 760 } })
  const partner = await browser.newPage()
  try {
    const changes = page.getByRole('textbox', { name: '文档正文' })
    await changes.click()
    await page.keyboard.insertText('未发布的内容')
    await expect(page.getByTitle('已保存', { exact: true })).toBeVisible()
    await viewer.goto('/p/' + id)
    await button(viewer, '复制并编辑').click()
    await viewer.getByLabel('作品名称').fill('我们的小组计划')
    await button(viewer, '创建并打开').click()
    await viewer.waitForURL(/\/room\//)
    const copyId = new URL(viewer.url()).pathname.split('/').at(-1)
    expect(copyId).not.toEqual(id)
    const { draft } = await (await viewer.request.get('/api/rooms/' + copyId)).json()
    expect(draft.title).toBe('我们的小组计划')
    expect(Object.keys(draft.files)).toEqual(['document.json'])
    const editor = viewer.getByRole('textbox', { name: '文档正文' })
    await expect(editor).toBeEditable()
    await expect(editor).toHaveText('周六在东门集合')
    await button(viewer, '邀请协作').click()
    await button(viewer, '生成邀请链接').click()
    await partner.goto(await viewer.getByLabel('编辑链接', { exact: true }).inputValue())
    await partner.getByRole('textbox', { name: '文档正文' }).click()
    await partner.keyboard.insertText('带水')
    await expect(editor).toContainText('带水')
    await expect(changes).not.toContainText('带水')
    await expect(changes).toContainText('未发布的内容')
  } finally {
    await viewer.close()
    await partner.close()
  }
})

test('复制后的行内选项从空记录开始，改选择能同步给副本的同伴，原文的选择不变', async ({ page, browser }) => {
  await page.request.post('/api/session', { data: {} })
  const html = `<p></p><button>东门</button><button>西门</button><script>
    const data = inkflow.data
    async function refresh() {
      document.querySelector('p').textContent = (await data.list('event'))[0]?.value || '待定'
    }
    document.querySelectorAll('button').forEach(b => b.onclick = async () => {
      await data.put('event', 'meet', b.textContent)
      await refresh()
    })
    data.subscribe('event', refresh)
    refresh()
  </script>`
  const response = await page.request.post('/api/compose', { data: {
    kind: 'document', title: '选个集合地点', blocks: [{ type: 'embed', height: 128, html }],
    manifest: { collections: { event: 'shared' } },
  } })
  const { id, revision } = await response.json()
  const path = '/api/rooms/' + id
  expect((await page.request.post(path + '/publish', { data: { revision } })).ok()).toBeTruthy()
  const view = (p: Page) => p.frameLocator('iframe[title="作品预览"]').first()
  const choice = (p: Page) => view(p).locator('p')
  const reader = await browser.newPage()
  const peer = await browser.newPage()
  try {
    await page.goto('/p/' + id)
    await view(page).getByRole('button', { name: '东门' }).click()
    await expect(choice(page)).toHaveText('东门')
    await reader.goto('/p/' + id)
    await expect(choice(reader)).toHaveText('东门')
    await button(reader, '复制并编辑').click()
    await button(reader, '创建并打开').click()
    await reader.waitForURL(/\/room\//)
    await expect(choice(reader)).toHaveText('待定')
    await button(reader, '邀请协作').click()
    await button(reader, '生成邀请链接').click()
    await peer.goto(await reader.getByLabel('编辑链接', { exact: true }).inputValue())
    await expect(choice(peer)).toHaveText('待定')
    await view(peer).getByRole('button', { name: '西门' }).click()
    await expect(choice(reader)).toHaveText('西门')
    await reader.reload()
    await expect(choice(reader)).toHaveText('西门')
    await page.reload()
    await expect(choice(page)).toHaveText('东门')
  } finally {
    await reader.close()
    await peer.close()
  }
})

test('五人同写一份文档，窄窗口仍能看到人数和使用编辑工具，离开后人数更新', async ({ page, browser }) => {
  const id = await create(page, 'document')
  const invite = await page.request.post('/api/rooms/' + id + '/invite', { data: { access: 'edit' } })
  const url = '/room/' + id + '#edit=' + (await invite.json()).key
  const peers = await Promise.all(Array.from({ length: 4 }, () => browser.newPage()))
  try {
    await Promise.all(peers.map(peer => peer.goto(url)))
    const group = page.getByRole('group', { name: /^在线：/ }), faces = group.locator('.ink-face')
    await expect(faces).toHaveCount(4)
    for (const width of [320, 1031, 1231]) {
      await page.setViewportSize({ width, height: 740 })
      await reachable(button(page, '重做'))
      await reachable(button(page, '邀请协作'))
      // A narrow bar keeps two pictures and says how many more there are.
      if (width < 600) await expect(group.getByText('+2', { exact: true })).toBeVisible()
      else await expect(faces.filter({ visible: true })).toHaveCount(4)
    }
    await peers[0].close()
    await expect(faces).toHaveCount(3)
  } finally {
    await Promise.all(peers.map(peer => peer.close()))
  }
})

for (const kind of ['document', 'board'] as const) {
  test((kind === 'document' ? '文档' : '白板') + '在手机横竖屏和窄窗口都能从顶部邀请和评论', async ({ page }) => {
    await create(page, kind)
    for (const [width, height] of [[320, 650], [480, 320], [844, 390], [1032, 740], [1280, 820]]) {
      await page.setViewportSize({ width, height })
      await reachable(button(page, '查看评论'))
      await reachable(button(page, '邀请协作'))
      await reachable(button(page, '撤销'))
    }
    await button(page, '查看评论').click()
    await expect(page.getByLabel('评论内容')).toBeEditable()
  })
}
