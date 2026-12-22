import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import type { Workspace } from '../../toolbar'
import { action } from '../action'
import { optionAt } from '../Poll'

const largest = 25 * 1024 * 1024

/** The files a paste means. Empty when it is really text, which may carry a snapshot picture of itself. */
export function clipboardFiles(data: DataTransfer | null): File[] {
  const files = [...data?.files ?? []]
  const html = data?.getData('text/html')
  if (!files.length || !html) return files
  const body = new DOMParser().parseFromString(html, 'text/html').body
  body.querySelectorAll('style,script,meta,title').forEach(node => node.remove())
  // A picture copied from a web page is one img and nothing else. Word and spreadsheets bring words or a table.
  const picture = body.querySelectorAll('img').length === 1 && !body.textContent!.trim() && !body.querySelector('table')
  return picture && files.every(file => file.type.startsWith('image/')) ? files : []
}

const fragment = (editor: Editor) => ySyncPluginKey.getState(editor.state)!.type as Y.XmlFragment

/** A place between two blocks that stays with its neighbours while people type, here or elsewhere. */
function mark(editor: Editor, index: number, beforeNext: boolean) {
  const type = fragment(editor)
  return Y.createRelativePositionFromTypeIndex(type, Math.min(index, type.length), beforeNext && index < type.length ? 0 : -1)
}

/** Where the files go: after the block in use. An empty line stays below them, for the words typed next. */
function here(editor: Editor, at?: number) {
  const { doc, selection } = editor.state, last = doc.lastChild
  // Past the last block, an empty last line still counts as the place.
  const inside = at === doc.content.size && last?.type.name === 'paragraph' && !last.content.size ? at - 1 : at
  const $pos = inside === undefined ? selection.$to : doc.resolve(inside)
  const block = $pos.depth ? $pos.node(1) : undefined
  const blank = $pos.depth === 1 && block!.type.name === 'paragraph' && !block!.content.size
  return mark(editor, $pos.index(0) + (block && !blank ? 1 : 0), blank)
}

function insert(editor: Editor, place: Y.RelativePosition, block: { type: string; data: string }) {
  const { state } = editor, { doc, selection, schema } = state
  const found = Y.createAbsolutePositionFromRelativePosition(place, fragment(editor).doc!)
  const index = Math.min(found?.index ?? doc.childCount, doc.childCount)
  let pos = 0
  for (let before = 0; before < index; before++) pos += doc.child(before).nodeSize
  const node = schema.nodes[block.type].create({ data: block.data })
  const tr = state.tr.insert(pos, index === doc.childCount ? [node, schema.nodes.paragraph.create()] : node)
  // A caret still at the end of the line it pasted on moves past the file, so the next one lands below.
  const { $from } = selection
  if (selection.empty && $from.depth === 1 && $from.after(1) === pos && $from.parentOffset === $from.parent.content.size) {
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + node.nodeSize + 1)))
  }
  action(editor, () => editor.view.dispatch(tr))
  return mark(editor, index + 1, false)
}

/** The option the caret or the position is in, by name. It may move while the picture is on its way. */
function optionHere(editor: Editor, at?: number) {
  const { state } = editor
  const found = optionAt(at === undefined ? state : state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(at)))))
  return found && String(found.option.attrs.id)
}
function insertIntoOption(editor: Editor, id: string, data: string) {
  let end: number | undefined
  editor.state.doc.descendants((node, pos) => { if (node.type.name === 'pollOption' && node.attrs.id === id) end = pos + node.nodeSize - 1; return end === undefined })
  if (end === undefined) return false
  action(editor, () => editor.view.dispatch(editor.state.tr.insert(end!, editor.schema.nodes.image.create({ data }))))
  return true
}

/** The end of the table cell the caret or the position is in. It stays with that cell while the picture is on its way. */
function cellHere(editor: Editor, at?: number) {
  const { state } = editor, $pos = at === undefined ? state.selection.$to : state.doc.resolve(at), binding = ySyncPluginKey.getState(state)!.binding
  for (let depth = $pos.depth; depth > 0; depth--) if (['tableCell', 'tableHeader'].includes($pos.node(depth).type.name)) {
    return absolutePositionToRelativePosition($pos.end(depth), binding.type, binding.mapping)
  }
}
function insertIntoCell(editor: Editor, place: Y.RelativePosition, data: string) {
  const binding = ySyncPluginKey.getState(editor.state)!.binding
  const end = relativePositionToAbsolutePosition(binding.doc, binding.type, place, binding.mapping)
  if (end === null) return false
  const $end = editor.state.doc.resolve(end), image = editor.schema.nodes.image.create({ data })
  // The picture takes the place of the empty line an empty cell starts with.
  const empty = $end.parent.childCount === 1 && $end.nodeBefore?.type.name === 'paragraph' && !$end.nodeBefore.content.size
  action(editor, () => editor.view.dispatch(editor.state.tr.replaceWith(empty ? end - 2 : end, end, image)))
  return true
}

/** fetch cannot report how much has been sent, so this uses the older interface. */
function send(room: NonNullable<Workspace['room']>, file: File, progress: (part: number) => void) {
  return new Promise<string>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', '/api/rooms/' + encodeURIComponent(room.id) + '/assets')
    if (room.key) request.setRequestHeader('Authorization', 'Bearer ' + room.key)
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.responseType = 'json'
    request.upload.onprogress = event => { if (event.lengthComputable) progress(event.loaded / event.total) }
    request.onload = () => request.status === 201 ? resolve(request.response.src)
      : reject(Error(request.response?.message ?? (request.status === 403 || request.status === 401 ? '你现在没有编辑权限。' : '服务器没有收下，请稍后再试。')))
    request.onerror = () => reject(Error('读不到这个文件，或网络中断了。文件夹需要先压缩。'))
    request.send(file)
  })
}

function blockFor(src: string, file: File) {
  const name = file.name.trim().slice(0, 200) || '文件'
  if (!/\.(?:png|jpg|webp|gif)$/.test(src)) return { type: 'file', data: JSON.stringify({ src, name, size: file.size }) }
  // Screenshots are all called image. That says nothing to someone who cannot see them.
  const alt = name.replace(/\.\w+$/, '').slice(0, 300)
  return { type: 'image', data: JSON.stringify({ src, alt: alt && alt !== 'image' ? alt : '图片' }) }
}

type Sending = { id: string; name: string; part: number }

export function useUploads(room: Workspace['room']) {
  const [sending, show] = useState<Sending[]>([])
  const [problems, report] = useState<string[]>([])

  useEffect(() => {
    if (!sending.length) return
    const stay = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', stay)
    return () => removeEventListener('beforeunload', stay)
  }, [sending.length > 0])

  async function add(editor: Editor, files: File[], at?: number) {
    if (!room) { report(['这件作品还没有保存。请先把它保存到你的空间，再插入一次。']); return }
    let place = here(editor, at)
    const option = optionHere(editor, at), cell = cellHere(editor, at)
    const queue = files.map(file => ({ file, id: crypto.randomUUID(), name: file.name || '文件', part: 0 }))
    report([])
    show(list => [...list, ...queue])
    // One at a time, so they arrive in the order they were chosen.
    for (const { file, id, name } of queue) {
      try {
        if (file.size > largest) throw Error('超过 25 MiB，请压缩或分开后再传。')
        if (!file.size) throw Error('这是空文件或文件夹。')
        const src = await send(room, file, part => show(list => list.map(item => item.id === id ? { ...item, part } : item)))
        if (editor.isDestroyed || !editor.isEditable) throw Error('作品已经重新读取或不能编辑了，请重新插入。')
        const block = blockFor(src, file)
        const held = block.type === 'image' && (option ? insertIntoOption(editor, option, block.data) : !!cell && insertIntoCell(editor, cell, block.data))
        if (!held) place = insert(editor, place, block)
      } catch (error) {
        report(list => [...list, '没能插入「' + name + '」：' + (error as Error).message])
      }
      show(list => list.filter(item => item.id !== id))
    }
  }

  const [now] = sending
  const status = (now || problems.length > 0) && <div className="ink-upload ink-uploads" role="status">
    {now && <><p>正在上传「{now.name}」{Math.round(now.part * 100)}%{sending.length > 1 && '，后面还有 ' + (sending.length - 1) + ' 个'}…</p>
      <progress max={1} value={now.part} aria-label="上传进度" /></>}
    {problems.map((problem, index) => <p key={index}>{problem}</p>)}
    {problems.length > 0 && <button type="button" onClick={() => report([])}>知道了</button>}
  </div>
  return { add, status }
}
