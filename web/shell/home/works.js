// New works in one click, and the visitor's own works.
import { create } from '../create'
import { root, $, $$ } from './core.js'
const kinds = { html: '网页', react: '应用', markdown: 'Markdown', document: '文档', board: '白板', bundle: '项目包' }

export function startCreating() {
  let busy = false
  root.addEventListener('click', event => {
    const link = event.target.closest('[data-create]')
    // A modified click still opens /new in another tab.
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    const status = $('.status', link.closest('.quick').parentElement)
    if (!busy)
      void create(link.dataset.create, (text, failed) => {
        busy = !failed
        status.role = failed ? 'alert' : 'status'
        status.textContent = text
      })
  })
  // The browser may restore this page from memory after Back.
  addEventListener('pageshow', event => {
    if (!event.persisted) return
    busy = false
    for (const e of $$('.status')) e.textContent = ''
    void recentWorks()
  })
}

/** Reading never creates an account. A first visit simply has nothing to show. */
export async function recentWorks() {
  const response = await fetch('/api/rooms').catch(() => undefined)
  if (!response?.ok) return
  // Someone already known goes to their works. The button for signing in would only puzzle them.
  const enter = $('.signin')
  if (enter) {
    enter.textContent = '我的作品'
    enter.href = '/new?open=workspace'
  }
  const { rooms } = await response.json(), group = $('#recent')
  if (!rooms.length) return
  $('ul', group).replaceChildren(...rooms.slice(0, 3).map(room => {
    const item = document.createElement('li'), link = document.createElement('a'), name = document.createElement('b')
    link.href = '/room/' + room.id
    link.title = room.title + '，' + kinds[room.kind] + '，' + new Date(room.updatedAt).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })
    name.textContent = room.title
    link.append(($(`[data-create=${room.kind}] svg`) ?? $('[data-create=html] svg')).cloneNode(true), name)
    item.append(link)
    return item
  }))
  group.hidden = false
}
