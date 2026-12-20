import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { describeNative } from '../sdk/native'

const editor = (page: Page) => page.getByRole('textbox', { name: '文档正文' })
const saved = (page: Page) => expect(page.getByTitle('已保存', { exact: true })).toBeVisible()

// The owner is separate so neither editor can fall back to an owner's session.
async function invite(owner: APIRequestContext) {
  await owner.post('/api/session', { data: {} })
  const data = { title: '观鸟约定', kind: 'document', blocks: [{ type: 'paragraph', text: '出发' }] }
  const { id } = await (await owner.post('/api/compose', { data })).json()
  const path = '/api/rooms/' + id
  const { key, inviteId } = await (await owner.post(path + '/invite', { data: { access: 'edit' } })).json()
  return {
    enter: async (page: Page) => {
      await page.goto('/room/' + id + '#edit=' + key)
      await saved(page)
      await editor(page).locator('p').first().click({ position: { x: 1, y: 10 } })
    },
    revoke: async () => expect((await owner.delete(path + '/invite/' + inviteId)).ok()).toBe(true),
    text: async () => (await (await owner.get(path + '/composition')).json()).composition.blocks[0].text,
  }
}

async function disconnect(page: Page) {
  await page.context().setOffline(true)
  await expect(page.getByText(/连接中断/)).toBeVisible()
}

test('两人用同一条邀请改同一句，撤销只去掉自己的字，重做并刷新后保留两份改动', async ({ page, browser, request }) => {
  const room = await invite(request)
  const peer = await browser.newPage()
  const both = [page, peer]
  try {
    await Promise.all(both.map(room.enter))
    // Prevent the first insertion from moving the other cursor before both edits exist.
    await disconnect(page)
    await Promise.all([page.keyboard.insertText('八点'), peer.keyboard.insertText('在东门')])
    await expect(editor(peer)).toContainText('在东门')
    await expect(editor(page)).toContainText('八点')
    await page.context().setOffline(false)
    for (const tab of both) {
      await expect(editor(tab)).toContainText('八点')
      await expect(editor(tab)).toContainText('在东门')
      await saved(tab)
    }
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    for (const tab of both) {
      await expect(editor(tab)).not.toContainText('八点')
      await expect(editor(tab)).toContainText('在东门')
    }
    await page.getByRole('button', { name: '重做', exact: true }).click()
    await expect(editor(peer)).toContainText('八点')
    await saved(page)
    await Promise.all(both.map(tab => tab.reload()))
    for (const tab of both) {
      await saved(tab)
      await expect(editor(tab)).toContainText('八点')
      await expect(editor(tab)).toContainText('在东门')
    }
    expect(await room.text()).toMatch(/^(?:八点在东门|在东门八点)出发$/)
  } finally {
    await peer.close()
    await room.revoke()
  }
})

test('拼音选字时同伴在句末补字，提交候选词后两边文字完整', async ({ page, browser, request, browserName }) => {
  test.skip(browserName !== 'chromium', '模拟拼音选字需要 Chrome 输入法接口')
  const room = await invite(request)
  const peer = await browser.newPage()
  try {
    await Promise.all([room.enter(page), room.enter(peer)])
    await editor(peer).locator('p').first().click()
    const ime = await page.context().newCDPSession(page)
    await ime.send('Input.imeSetComposition', { text: 'zao', selectionStart: 3, selectionEnd: 3 })
    await expect(editor(page)).toContainText('zao')
    await peer.keyboard.insertText('去观鸟')
    await expect(editor(page)).toContainText('去观鸟')
    await ime.send('Input.insertText', { text: '早上' })
    await expect(editor(peer)).toContainText('早上')
    await saved(page)
    await saved(peer)
    expect(await room.text()).toBe('早上出发去观鸟')
  } finally {
    await peer.close()
    await room.revoke()
  }
})

test('断网期间邀请被撤销，未同步的文字可下载，原文不变', async ({ page, request }) => {
  const room = await invite(request)
  await room.enter(page)
  await disconnect(page)
  await page.keyboard.insertText('带望远镜再')
  await expect(editor(page)).toContainText('带望远镜再')
  await room.revoke()
  await page.context().setOffline(false)
  await expect(page.getByText(/编辑权限已变更/)).toBeVisible()
  await expect(editor(page)).toHaveCount(0)
  const reader = page.getByRole('document', { name: '文档正文' })
  await reader.click()
  await page.keyboard.insertText('不能写入')
  await expect(reader).toHaveText('出发')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '下载副本', exact: true }).click(),
  ])
  const copy = JSON.parse(readFileSync(await file.path(), 'utf8'))
  expect(describeNative(copy)).toMatchObject({ blocks: [{ text: '带望远镜再出发' }] })
  expect(await room.text()).toBe('出发')
})
