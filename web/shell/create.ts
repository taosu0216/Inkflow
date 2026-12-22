// New works in one click, from the front page and from /new.
import { workspaceApi } from '../workspace-api'

export type Kind = 'document' | 'board' | 'html' | 'react' | 'bundle'
const page = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>未命名网页</title>
<style>
  body { margin: 0; padding: 8vw; font: 16px/1.7 system-ui; }
</style>
<h1>写下标题</h1>
<p>点右下角的 inkFlow，选「编辑源码」，或让 agent 来写这一页。</p>
</html>
`
const app = `import React, { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return <main>
    <h1>未命名应用</h1>
    <button onClick={() => setCount(count + 1)}>点了 {count} 次</button>
  </main>
}
`
const blank: Record<Exclude<Kind, 'bundle'>, [path: string, work: object]> = {
  document: ['compose', { title: '未命名文档', kind: 'document', blocks: [] }],
  board: ['compose', { title: '未命名白板', kind: 'board', shapes: [] }],
  html: ['rooms', { title: '未命名网页', kind: 'html', files: { 'index.html': page } }],
  react: ['rooms', { title: '未命名应用', kind: 'react', files: { 'main.tsx': app,
    'styles.css': 'body { margin: 0; font: 16px/1.7 system-ui }\nmain { padding: 8vw }\nbutton { padding: .5em 1em; font: inherit; cursor: pointer }\n' } }],
}

/** A whole project comes as a ZIP file. */
const pick = () => new Promise<File>(done => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.zip,application/zip' })
  input.onchange = () => { if (input.files?.[0]) done(input.files[0]) }
  input.click()
})
async function upload(file: File) {
  const [{ uploadBundle, readArchive, packageLimits }, { InkflowClient, RequestError }] = await Promise.all([import('../../sdk/archive'), import('../../sdk/client')])
  if (file.size > packageLimits.compressed) throw new RequestError(413, '作品包最大 4 MiB。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  readArchive(bytes)
  return uploadBundle(new InkflowClient(location.origin), bytes, { title: file.name.replace(/\.zip$/i, '').slice(0, 120) || '未命名项目' })
}

/** Makes a work of this kind and opens it. `say` hears how it goes, and whether it failed. */
export async function create(kind: Kind, say: (text: string, failed?: boolean) => void) {
  const file = kind === 'bundle' ? await pick() : undefined
  say(file ? '正在上传…' : '正在新建…')
  try {
    await workspaceApi('session', 'POST', {})
    const { id, key } = file ? await upload(file) : await workspaceApi<{ id: string; key?: string }>(blank[kind as keyof typeof blank][0], 'POST', blank[kind as keyof typeof blank][1])
    location.href = '/room/' + id + (key ? '#edit=' + encodeURIComponent(key) : '')
  } catch (error) {
    say((error as { status?: number }).status ? (error as Error).message : '没有新建成功。请检查网络后重试。', true)
  }
}
