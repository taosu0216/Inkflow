import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import { DOMParser as BlockParser } from '@tiptap/pm/model'
import { relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import { Placeholder } from '@tiptap/extensions'
import {
  Blocks, Bold, ChevronDown, Code, Italic, Link, List, ListChecks, ListOrdered, PencilLine, Plus, Quote, Strikethrough, Table2, Underline,
} from 'lucide-react'
import * as Y from 'yjs'
import type { DocumentTheme } from '../../src/native'
import { documentSettings, documentTheme, nativeData, writingExtensions } from './model'
import { documentAnchors } from './anchors'
import { action, format } from './doc/action'
import { ChoiceDialog, Dialog, DocumentContext, EmbedDialog, richNodes } from './doc/blocks'
import { BlockHandle } from './doc/BlockHandle'
import type { BlockCommand, Insert } from './doc/commands'
import { inlineNodes } from './doc/inline'
import { Folding, unfoldAll } from './doc/folding'
import { openSection } from './doc/section'
import { ModeMenu } from './doc/ModeMenu'
import { looksLikeMarkdown, markdownToHtml } from './doc/markdown'
import { LiveDialog } from './doc/LiveView'
import { DataDialog, richReviewNodes, samples } from './doc/review'
import { Deck, Slides } from './doc/Slides'
import { client, messageFor } from '../session'
import { isReviewType } from '../../src/review'
import { Outline } from './doc/Outline'
import { SelectionBar } from './doc/SelectionBar'
import { slashCommands, SlashMenu, type SlashBridge } from './doc/SlashMenu'
import { TableBar } from './doc/TableBar'
import { HistoryTools, identity, Tool, TopBar, type Workspace } from './toolbar'
import { agentLogo } from './logos'
import '../shell/anchors.css'
import './doc/document.css'
import './doc/review.css'

function LinkDialog({ editor, close }: { editor: Editor; close: () => void }) {
  const current = editor.getAttributes('link').href ?? ''
  const [url, setUrl] = useState<string>(current)
  const [error, setError] = useState(false)
  function update(href: string, text = href) {
    action(editor, () => {
      const chain = editor.chain().focus().extendMarkRange('link')
      if (!href) chain.unsetLink().run()
      else if (!current && editor.state.selection.empty) {
        chain.insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).run()
      } else chain.setLink({ href }).run()
    })
    close()
  }
  return <Dialog label="链接" close={close}>
    <form onSubmit={e => {
      e.preventDefault()
      try {
        const value = url.trim()
        if (/^[^\s@:/?#\\]+@(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]+$/u.test(value)) {
          return update('mailto:' + value, value)
        }
        const address = new URL(value.includes(':') ? value : 'https://' + value)
        if (!['http:', 'https:', 'mailto:'].includes(address.protocol)) throw Error()
        update(address.href)
      } catch { setError(true) }
    }}>
      <input placeholder="网址或邮箱地址" aria-label="链接地址" value={url} onChange={e => setUrl(e.target.value)} autoFocus required />
      {error && <p role="alert">请输入网页或邮件地址。</p>}
      <footer>
        {current && <button type="button" onClick={() => update('')}>删除链接</button>}
        <button type="button" onClick={close}>取消</button>
        <button type="submit">确定</button>
      </footer>
    </form>
  </Dialog>
}

function Formatting({ editor, open }: { editor: Editor; open: (name: 'link' | Insert) => void }) {
  const heading = editor.getAttributes('heading').level ?? 0
  return <>
    <label className="ink-format">
      <select aria-label="段落样式" value={heading} onChange={e => {
        const level = Number(e.target.value)
        if (level === 0) format(editor, c => c.setParagraph())
        else format(editor, c => c.setHeading({ level: level as 1 | 2 | 3 }))
      }}>
        <option value="0">正文</option>
        <option value="1">标题 1</option>
        <option value="2">标题 2</option>
        <option value="3">标题 3</option>
      </select><ChevronDown size={14} />
    </label>
    <i />
    <Tool label="加粗" shortcut="⌘ / Ctrl B" icon={Bold} active={editor.isActive('bold')} onClick={() => format(editor, c => c.toggleBold())} />
    <Tool label="斜体" shortcut="⌘ / Ctrl I" icon={Italic} active={editor.isActive('italic')} onClick={() => format(editor, c => c.toggleItalic())} />
    <Tool label="下划线" shortcut="⌘ / Ctrl U" icon={Underline} active={editor.isActive('underline')} onClick={() => format(editor, c => c.toggleUnderline())} />
    <Tool label="删除线" icon={Strikethrough} active={editor.isActive('strike')} onClick={() => format(editor, c => c.toggleStrike())} />
    <Tool label="链接" icon={Link} shortcut="⌘ / Ctrl K" active={editor.isActive('link')} onClick={() => open('link')} />
    <i />
    <Tool label="待办列表" icon={ListChecks} active={editor.isActive('taskList')} onClick={() => format(editor, c => c.toggleTaskList())} />
    <Tool label="无序列表" icon={List} active={editor.isActive('bulletList')} onClick={() => format(editor, c => c.toggleBulletList())} />
    <Tool label="有序列表" icon={ListOrdered} active={editor.isActive('orderedList')} onClick={() => format(editor, c => c.toggleOrderedList())} />
    <Tool label="引用" icon={Quote} active={editor.isActive('blockquote')} onClick={() => format(editor, c => c.toggleBlockquote())} />
    <Tool label="代码块" icon={Code} active={editor.isActive('codeBlock')} onClick={() => format(editor, c => c.toggleCodeBlock())} />
    <Tool label="表格" icon={Table2} active={editor.isActive('table')} onClick={() => format(editor, c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))} />
    <Tool label="插入交互块" icon={Blocks} onClick={() => open('embed')} />
    <Tool label="插入更多内容" icon={Plus} shortcut="行首输入 /" onClick={() => action(editor, () => {
      const { $from, empty } = editor.state.selection
      const chain = editor.chain().focus()
      // The menu needs a line of its own. Never split the sentence at the caret.
      if (!empty || $from.parent.content.size) {
        const end = $from.depth ? $from.after(1) : editor.state.doc.content.size
        chain.insertContentAt(end, { type: 'paragraph' }).setTextSelection(end + 1)
      }
      chain.insertContent('/').run()
    })} />
    <i />
    <HistoryTools undo={editor.can().undo() ? () => editor.chain().focus().undo().run() : undefined}
      redo={editor.can().redo() ? () => editor.chain().focus().redo().run() : undefined} />
  </>
}

/** A block needs a line of its own. It never splits the sentence at the caret. */
function insertBlock(editor: Editor, block: { type: string; attrs: object }) {
  const { $from } = editor.state.selection
  const blank = $from.depth === 1 && $from.parent.type.name === 'paragraph' && !$from.parent.content.size
  const end = $from.depth ? $from.after(1) : editor.state.doc.content.size
  const chain = editor.chain().focus()
  if (blank) chain.insertContentAt({ from: $from.before(1), to: end }, [block, { type: 'paragraph' }]).run()
  else chain.insertContentAt(end, [block, { type: 'paragraph' }]).run()
}

function useTheme(doc: Y.Doc) {
  const [theme, show] = useState(() => documentTheme(doc))
  useEffect(() => {
    const settings = documentSettings(doc)
    const update = () => show(documentTheme(doc))
    update()
    settings.observe(update)
    return () => settings.unobserve(update)
  }, [doc])
  return [theme, (next: DocumentTheme) => { if (next !== theme) documentSettings(doc).set('theme', next) }] as const
}

function caret({ name, color, id, agent }: Record<string, unknown>) {
  const node = document.createElement('span')
  node.className = 'collaboration-carets__caret is-moving' + (agent ? ' is-agent' : '')
  node.dataset.peer = String(id)
  node.style.setProperty('--peer', String(color))
  const label = document.createElement('span')
  label.className = 'collaboration-carets__label'
  label.textContent = String(name)
  const logo = agent && agentLogo(String(name))
  if (logo) label.insertBefore(Object.assign(document.createElement('img'), { className: 'ink-logo', src: logo, alt: '' }), label.firstChild)
  node.appendChild(label)
  return node
}

const pictures = (data?: DataTransfer | null) => [...data?.files ?? []].filter(file => /^image\/(?:png|jpeg|webp|gif)$/.test(file.type))

function ImageDialog({ insert, close }: { insert: (files: File[]) => void; close: () => void }) {
  return <Dialog label="插入图片" close={close}>
    <label className="ink-file">选择图片，PNG、JPEG、WebP 或 GIF，每张最大 4 MiB
      <input type="file" autoFocus accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={event => {
        const files = [...event.target.files ?? []]
        if (files.length) { insert(files); close() }
      }} /></label>
    <footer><button type="button" onClick={close}>取消</button></footer>
  </Dialog>
}

export default function Document(workspace: Workspace) {
  const { doc, readOnly, awareness, project, publishedId, onAnnotate } = workspace
  const [dialog, setDialog] = useState<'link' | Insert>()
  const [following, follow] = useState<number>()
  const [preset, choose] = useState<string>()
  const [previewing, preview] = useState(false)
  const [theme, setTheme] = useTheme(doc)
  const slash = useRef<SlashBridge | null>(null)
  const editing = !readOnly && !previewing
  const [upload, report] = useState('')
  const place = useRef<((files: File[]) => void) | null>(null)
  const syncTasks = ({ editor }: { editor: Editor }) => {
    editor.view.dom.querySelectorAll<HTMLInputElement>('li input[type="checkbox"]').forEach(box => {
      if (box.disabled === editor.isEditable) box.disabled = !editor.isEditable
    })
  }
  const editor = useEditor({
    editable: editing,
    extensions: [
      ...writingExtensions(readOnly, [...richNodes, ...inlineNodes, ...richReviewNodes]), Slides,
      ...(readOnly ? [] : [
        slashCommands(slash), Folding,
        Placeholder.configure({
          includeChildren: true,
          placeholder: ({ node, editor }) => node.type.name === 'heading' ? '标题 ' + node.attrs.level
            : node.type.name !== 'paragraph' ? '' : editor.isEmpty ? '写点什么，输入 / 插入内容，输入 @ 提到某人' : '输入 / 插入内容',
        }),
      ]),
      Collaboration.configure({ document: doc }),
      ...(awareness ? [CollaborationCaret.configure({
        provider: { awareness }, user: identity(awareness.clientID), render: caret,
        selectionRender: ({ color }) => ({ class: 'collaboration-carets__selection', style: `--peer: ${color}` }),
      })] : []),
    ],
    editorProps: {
      attributes: { 'aria-label': '文档正文' },
      handleKeyDown: (view, event) => {
        if (!view.editable || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return false
        event.preventDefault()
        setDialog('link')
        return true
      },
      handleDrop: (view, event) => {
        const files = pictures(event.dataTransfer)
        if (!files.length || !view.editable) return false
        event.preventDefault()
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
        if (at) editor?.commands.setTextSelection(at.pos)
        place.current?.(files)
        return true
      },
      handlePaste: (view, event) => {
        const data = event.clipboardData
        if (pictures(data).length && !data?.getData('text/html')) { place.current?.(pictures(data)); return true }
        const text = data?.getData('text/plain') ?? ''
        // Rich content already carries its structure. Code stays exactly as copied.
        if (!text || data?.getData('text/html') || view.state.selection.$from.parent.type.spec.code || !looksLikeMarkdown(text)) return false
        const body = new DOMParser().parseFromString(markdownToHtml(text), 'text/html').body
        const slice = BlockParser.fromSchema(view.state.schema).parseSlice(body)
        view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView())
        return true
      },
    },
    onCreate: syncTasks,
    onUpdate: syncTasks,
    shouldRerenderOnTransaction: true,
  }, [doc])
  const [epoch] = useState(() => nativeData(project).epoch ?? '')
  useEffect(() => editor ? documentAnchors(editor, epoch) : undefined, [editor, epoch])

  useEffect(() => {
    if (!editor) return
    editor.setEditable(editing)
    editor.view.dom.setAttribute('role', editing ? 'textbox' : 'document')
    if (editing) editor.view.dom.setAttribute('aria-multiline', 'true')
    else editor.view.dom.removeAttribute('aria-multiline')
    syncTasks({ editor })
  }, [editor, editing])

  useEffect(() => editor ? openSection(editor) : undefined, [editor])

  // Names appear while someone is moving, then leave the text readable.
  useEffect(() => {
    if (!editor || !awareness) return
    const timers = new Map<number, ReturnType<typeof setTimeout>>()
    const moved = ({ updated }: { updated: number[] }) => requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      for (const id of updated) {
        const node = editor.view.dom.querySelector(`[data-peer="${id}"]`)
        if (!node) continue
        node.classList.add('is-moving')
        clearTimeout(timers.get(id))
        timers.set(id, setTimeout(() => editor.isDestroyed || editor.view.dom.querySelector(`[data-peer="${id}"]`)?.classList.remove('is-moving'), 2200))
      }
    })
    awareness.on('change', moved)
    return () => { awareness.off('change', moved); timers.forEach(clearTimeout) }
  }, [editor, awareness])

  place.current = editing ? files => void addImages(files) : null
  async function addImages(files: File[]) {
    const { room } = workspace
    if (!room || !editor) { report('请先保存作品，再插入图片。'); return }
    report('正在上传图片…')
    try {
      for (const file of files) {
        if (file.size > 4 * 1024 * 1024) throw Error(file.name + ' 超过 4 MiB，请压缩后再传。')
        const { src } = await client.uploadImage(room, new Uint8Array(await file.arrayBuffer()))
        if (editor.isDestroyed) return
        const data = JSON.stringify({ src, alt: file.name.replace(/\.\w+$/, '').slice(0, 300) || '图片' })
        action(editor, () => insertBlock(editor, { type: 'image', attrs: { data } }))
      }
      report('')
    } catch (error) { report(error instanceof Error && !('status' in error) ? error.message : messageFor(error)) }
  }

  if (!editor) return null
  const close = () => setDialog(undefined)

  // The page keeps up with one person until the reader scrolls, types or presses the picture again.
  const latest = useRef(reveal)
  latest.current = reveal
  useEffect(() => {
    if (!awareness || following === undefined) return
    let timer: ReturnType<typeof setTimeout> | undefined, seen = ''
    const track = () => {
      const state = awareness.getStates().get(following)
      if (!state) return follow(undefined)
      const at = JSON.stringify(state.cursor?.head ?? null)
      if (at === seen) return
      seen = at
      clearTimeout(timer)
      timer = setTimeout(() => latest.current(following), 160)
    }
    // Pressing the picture again is for the picture to handle. Any other key stops, though the picture still has the keyboard.
    const stop = (event: Event) => {
      const press = event.type === 'pointerdown' || ['Enter', ' '].includes((event as KeyboardEvent).key)
      if (!press || !(event.target as Element).closest?.('.ink-crew')) follow(undefined)
    }
    const events = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const
    awareness.on('change', track)
    events.forEach(name => window.addEventListener(name, stop, { capture: true, passive: true }))
    return () => {
      clearTimeout(timer)
      awareness.off('change', track)
      events.forEach(name => window.removeEventListener(name, stop, true))
    }
  }, [awareness, following])

  function visit(id: number) {
    follow(following === id ? undefined : id)
    reveal(id)
  }
  function reveal(id: number) {
    const binding = editor && ySyncPluginKey.getState(editor.state)?.binding
    const head = awareness?.getStates().get(id)?.cursor?.head
    if (!binding || !head || !editor) return
    const pos = relativePositionToAbsolutePosition(binding.doc, binding.type, Y.createRelativePositionFromJSON(head), binding.mapping)
    if (pos === null || pos > editor.state.doc.content.size) return
    const page = editor.view.dom.closest('.ink-page')!, box = page.getBoundingClientRect()
    page.scrollBy({ top: editor.view.coordsAtPos(pos).top - box.top - box.height * .4,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    editor.view.dom.querySelector(`[data-peer="${id}"]`)?.classList.add('is-moving')
  }

  return <DocumentContext.Provider value={{ manifest: project.files['inkflow.json'], room: workspace.room, publishedId, editing, dark: theme === 'night' }}>
    <TopBar workspace={workspace} onPeer={visit} following={following}
      menu={!readOnly && <ModeMenu reading={previewing} theme={theme} setTheme={setTheme}
        read={value => {
          slash.current?.show(undefined)
          // Readers get the whole text, so the preview does too.
          if (value) unfoldAll(editor.view)
          preview(value)
        }} />} />
    <div className="ink-page" data-theme={theme} data-margin={!!workspace.margin || undefined} data-presenting={workspace.presenting || undefined}>
      <EditorContent className="ink-paper" editor={editor} />
      {!previewing && workspace.margin}
    </div>
    {workspace.presenting ? <Deck editor={editor} /> : <Outline editor={editor} />}
    {upload && <p className="ink-upload" role="status">{upload}{!upload.endsWith('…') && <button type="button" onClick={() => report('')}>知道了</button>}</p>}
    {editing && <>
      <div className="ink-tools ink-float" role="toolbar" aria-label="文档工具"><Formatting editor={editor} open={setDialog} /></div>
      <BlockHandle editor={editor} />
      <TableBar editor={editor} />
      <SlashMenu editor={editor} bridge={slash} workspace={workspace} open={(name, preset) => { choose(preset); setDialog(name) }} />
    </>}
    {(editing || onAnnotate) && !previewing && <SelectionBar editor={editor} epoch={epoch} editing={editing} annotate={onAnnotate} link={() => setDialog('link')} />}
    {previewing && <button type="button" className="ink-return" onClick={() => preview(false)}><PencilLine size={16} />继续编辑</button>}
    {dialog === 'link' && <LinkDialog editor={editor} close={close} />}
    {dialog === 'choice' && <ChoiceDialog close={close} apply={question => {
      action(editor, () => editor.chain().focus().insertContent([
        { type: 'choice', attrs: { ...question, id: crypto.randomUUID() } }, { type: 'text', text: ' ' },
      ]).run())
    }} />}
    {dialog === 'live' && <LiveDialog room={workspace.room} preset={preset} close={close} apply={data => action(editor, () => insertBlock(editor, { type: 'live', attrs: { data } }))} />}
    {dialog === 'image' && <ImageDialog close={close} insert={files => place.current?.(files)} />}
    {dialog && dialog !== 'image' && dialog !== 'file' && dialog !== 'live' && isReviewType(dialog) && <DataDialog type={dialog} initial={samples[dialog]()} close={close}
      apply={data => action(editor, () => insertBlock(editor, { type: dialog, attrs: { data } }))} />}
    {dialog === 'embed' && <EmbedDialog close={close} apply={attrs => {
      action(editor, () => editor.chain().focus().insertContent([{ type: 'embed', attrs }, { type: 'paragraph' }]).run())
    }} />}
  </DocumentContext.Provider>
}
