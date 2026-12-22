// New works in one click, and the visitor's own works.
import { workspaceApi } from '../../workspace-api'
import { root, $ } from './core.js'
const kinds = { html: '网页', react: '应用', markdown: 'Markdown', document: '文档', board: '白板', bundle: '项目包' }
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
const blank = {
  document: ['compose', { title: '未命名文档', kind: 'document', blocks: [] }],
  board: ['compose', { title: '未命名白板', kind: 'board', shapes: [] }],
  html: ['rooms', { title: '未命名网页', kind: 'html', files: { 'index.html': page } }],
}

export function startCreating() {
  const status = $('[data-status]'),
    group = $('.quick')
  root.addEventListener('click', async event => {
    const link = event.target.closest('[data-create]')
    // A modified click still opens the editor in another tab.
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    if (group.ariaBusy === 'true') return
    group.ariaBusy = 'true'
    status.role = 'status'
    status.textContent = '正在新建…'
    try {
      await workspaceApi('session', 'POST', {})
      const { id } = await workspaceApi(blank[link.dataset.create][0], 'POST', blank[link.dataset.create][1])
      location.href = '/room/' + id
    } catch {
      group.ariaBusy = null
      status.role = 'alert'
      status.textContent = '没有新建成功。请检查网络后重试。'
    }
  })
  // The browser may restore this page from memory after Back.
  addEventListener('pageshow', event => {
    if (event.persisted) {
      group.ariaBusy = null
      status.textContent = ''
    }
  })
}

/** Reading never creates an account. A first visit simply has nothing to show. */
export async function recentWorks() {
  const response = await fetch('/api/rooms').catch(() => undefined)
  if (!response?.ok) return
  const { rooms } = await response.json(), group = $('#recent')
  if (!rooms.length) return
  $('ul', group).replaceChildren(...rooms.slice(0, 3).map(room => {
    const item = document.createElement('li'), link = document.createElement('a'), name = document.createElement('b')
    link.href = '/room/' + room.id
    link.title = room.title + '，' + kinds[room.kind] + '，' + new Date(room.updatedAt).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })
    name.textContent = room.title
    link.append($(`[data-create=${blank[room.kind] ? room.kind : 'html'}] svg`).cloneNode(true), name)
    item.append(link)
    return item
  }))
  group.hidden = false
}
