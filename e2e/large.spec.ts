import { randomBytes } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { createWorkspace } from '../sdk/public'

test('脚本和素材合起来超过 2 MB 的项目包能打开，脚本照常运行，仍然拿不到登录信息', async ({ page }) => {
  const noise = randomBytes(1_900_000).toString('base64')
  const archive = zipSync({
    'dist/index.html': strToU8('<!doctype html><title>大作品</title><h1>还没运行</h1><script src="app.js"></script>'),
    'dist/app.js': strToU8(`const data = '${noise}'
let session = '拿不到登录信息'
try { session = parent.document.cookie + localStorage.length } catch {}
document.querySelector('h1').textContent = data.length + ' ' + session`),
  }, { level: 6 })
  await page.request.post('/api/session', { data: { name: '小林' } })
  const created = await page.request.post('/api/bundles?title=Large', { headers: { 'Content-Type': 'application/zip' }, data: Buffer.from(archive) })
  expect(created.ok(), await created.text()).toBe(true)
  await page.goto('/room/' + (await created.json()).id)
  await expect(page.frameLocator('iframe').first().getByRole('heading', { level: 1 })).toHaveText(noise.length + ' 拿不到登录信息')
})

test('一次改动超过 128 KB 时，文档照样能保存', async ({ baseURL }) => {
  const { client } = await createWorkspace(baseURL!, '作者')
  const embed = (letter: string) => ({ type: 'embed', html: '<p>' + letter.repeat(200_000) + '</p>', height: 200 })
  const work = await client.compose({ title: '带图的文档', kind: 'document', blocks: [{ type: 'paragraph', text: '第一段' }, embed('a')] })
  const { revision } = await client.patchComposition(work, [{ op: 'splice', index: 1, deleteCount: 1, blocks: [embed('b')] }], work.revision)
  expect(revision).toBe(work.revision + 1)
})
