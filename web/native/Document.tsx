import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type ReactNodeViewProps } from '@tiptap/react'
import type { ChainedCommands, Editor } from '@tiptap/core'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import Bold from 'kubai-icons-react/line/icons/bold'
import Italic from 'kubai-icons-react/line/icons/italic'
import Underline from 'kubai-icons-react/line/icons/underline'
import Strike from 'kubai-icons-react/line/icons/strikethrough'
import List from 'kubai-icons-react/line/icons/list'
import Ordered from 'kubai-icons-react/line/icons/list-ordered'
import Tasks from 'kubai-icons-react/line/icons/list-checks'
import Quote from 'kubai-icons-react/line/icons/quote'
import Code from 'kubai-icons-react/line/icons/code'
import Link from 'kubai-icons-react/line/icons/link-2'
import Blocks from 'kubai-icons-react/line/icons/blocks'
import Chevron from 'kubai-icons-react/line/icons/chevron-down'
import Pencil from 'kubai-icons-react/line/icons/pencil'
import Trash from 'kubai-icons-react/line/icons/trash'
import Grip from 'kubai-icons-react/line/icons/grip'
import Message from 'kubai-icons-react/icons/message-circle'
import type { Project } from '../../src/domain'
import { Preview } from '../Preview'
import { Embed, nativeData, writingExtensions } from './model'
import { documentAnchors, selectedText } from './anchors'
import { HistoryTools, identity, Tool, TopBar, type Workspace } from './toolbar'
import '../shell/anchors.css'

// Typing is grouped by time. A toolbar or embedded-block action must be undoable on its own.
function action(editor: Editor, run: () => void) {
  const history = yUndoPluginKey.getState(editor.state)?.undoManager
  history?.stopCapturing()
  run()
  history?.stopCapturing()
}

const EmbedContext = createContext<{ manifest?: string; publishedId?: string; room?: Workspace['room'] }>({})
const example = `<style>
body { margin: 0; padding: 22px; color: #144c42; background: #f0f7f3; font: 15px system-ui }
label { display: flex; justify-content: space-between; margin-bottom: 18px }
input { accent-color: #156255; width: 100% }
</style>
<label for="days">旅行天数 <output id="value">5 天</output></label>
<input id="days" type="range" min="1" max="14" value="5"
  oninput="document.querySelector('output').value = this.value + ' 天'">`

function EmbedPreview({ html, height, demo }: { html: string; height: number; demo?: boolean }) {
  const { manifest, publishedId, room } = useContext(EmbedContext)
  const project = useMemo<Project>(() => {
    const files: Project['files'] = { 'index.html': html }
    if (manifest) files['inkflow.json'] = manifest
    return { kind: 'html', title: '交互内容', files }
  }, [html, manifest])
  return <div className="ink-embed-preview" style={{ height }}>
    <Preview project={project} room={demo || publishedId ? undefined : room} publishedId={demo ? undefined : publishedId} />
  </div>
}

function Dialog({ label, close, children }: { label: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="ink-dialog" aria-label={label} onCancel={close}
    onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
    <div><h2>{label}</h2>{children}</div>
  </dialog>
}

type Block = { html: string; height: number }
function EmbedDialog({ initial, apply, close }: { initial?: Block; apply: (block: Block) => void; close: () => void }) {
  const [html, setHtml] = useState(initial?.html ?? example)
  const [preview, setPreview] = useState(html)
  const [height, setHeight] = useState(String(initial?.height ?? 118))
  useEffect(() => {
    const timeout = setTimeout(() => setPreview(html), 300)
    return () => clearTimeout(timeout)
  }, [html])
  return <Dialog label={initial ? '编辑交互块' : '插入交互块'} close={close}>
    <form onSubmit={e => {
      e.preventDefault()
      apply({ html, height: Number(height) })
      close()
    }}>
      <label>HTML 代码
        <textarea aria-label="HTML 代码" spellCheck={false} required value={html} autoFocus
          onChange={e => setHtml(e.target.value)} />
      </label>
      <div className="ink-preview-label">预览
        <label>高度 <input type="number" required min={80} max={1600} aria-label="高度" value={height}
          onChange={e => setHeight(e.target.value)} /> 像素</label>
      </div>
      <EmbedPreview html={preview} height={Math.min(1600, Math.max(80, Number(height)))} demo />
      <footer><button type="button" onClick={close}>取消</button>
        <button type="submit" disabled={!html.trim()}>{initial ? '应用' : '插入'}</button>
      </footer>
    </form>
  </Dialog>
}

function EmbedNode({ node, editor, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const [editing, setEditing] = useState(false)
  const html = typeof node.attrs.html === 'string' ? node.attrs.html : ''
  const height = Math.max(80, Math.min(1600, Number(node.attrs.height) || 220))
  return <NodeViewWrapper contentEditable={false} className="ink-embed">
    {editor.isEditable && <div className="ink-embed-actions">
      <span data-drag-handle=""><Grip size={16} />交互块</span>
      <Tool icon={Pencil} label="编辑交互块" onClick={() => setEditing(true)} />
      <Tool icon={Trash} label="删除交互块" onClick={() => action(editor, deleteNode)} />
    </div>}
    <EmbedPreview html={html} height={height} />
    {editing && <EmbedDialog initial={{ html, height }} apply={attrs => action(editor, () => updateAttributes(attrs))} close={() => setEditing(false)} />}
  </NodeViewWrapper>
}

const Interactive = Embed.extend({ addNodeView: () => ReactNodeViewRenderer(EmbedNode) })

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

function Formatting({ editor, open }: { editor: Editor; open: (name: 'link' | 'embed') => void }) {
  const format = (change: (chain: ChainedCommands) => ChainedCommands) =>
    action(editor, () => change(editor.chain().focus()).run())
  const heading = editor.getAttributes('heading').level ?? 0
  return <>
    <label className="ink-format">
      <select aria-label="段落样式" value={heading} onChange={e => {
        const level = Number(e.target.value)
        if (level === 0) format(c => c.setParagraph())
        else format(c => c.setHeading({ level: level as 1 | 2 | 3 }))
      }}>
        <option value="0">正文</option>
        <option value="1">标题 1</option>
        <option value="2">标题 2</option>
        <option value="3">标题 3</option>
      </select><Chevron size={14} />
    </label>
    <i />
    <Tool label="加粗" shortcut="⌘ / Ctrl B" icon={Bold} active={editor.isActive('bold')} onClick={() => format(c => c.toggleBold())} />
    <Tool label="斜体" shortcut="⌘ / Ctrl I" icon={Italic} active={editor.isActive('italic')} onClick={() => format(c => c.toggleItalic())} />
    <Tool label="下划线" icon={Underline} active={editor.isActive('underline')} onClick={() => format(c => c.toggleUnderline())} />
    <Tool label="删除线" icon={Strike} active={editor.isActive('strike')} onClick={() => format(c => c.toggleStrike())} />
    <Tool label="链接" icon={Link} shortcut="⌘ / Ctrl K" active={editor.isActive('link')} onClick={() => open('link')} />
    <i />
    <Tool label="待办列表" icon={Tasks} active={editor.isActive('taskList')} onClick={() => format(c => c.toggleTaskList())} />
    <Tool label="无序列表" icon={List} active={editor.isActive('bulletList')} onClick={() => format(c => c.toggleBulletList())} />
    <Tool label="有序列表" icon={Ordered} active={editor.isActive('orderedList')} onClick={() => format(c => c.toggleOrderedList())} />
    <Tool label="引用" icon={Quote} active={editor.isActive('blockquote')} onClick={() => format(c => c.toggleBlockquote())} />
    <Tool label="代码块" icon={Code} active={editor.isActive('codeBlock')} onClick={() => format(c => c.toggleCodeBlock())} />
    <Tool label="插入交互块" icon={Blocks} onClick={() => open('embed')}>交互块</Tool>
    <i />
    <HistoryTools undo={editor.can().undo() ? () => editor.chain().focus().undo().run() : undefined}
      redo={editor.can().redo() ? () => editor.chain().focus().redo().run() : undefined} />
  </>
}

function SelectionComment({ editor, epoch, annotate }: {
  editor: Editor
  epoch: string
  annotate: NonNullable<Workspace['onAnnotate']>
}) {
  const [button, show] = useState<{ left: number; top: number; range: Range }>()
  const send = (range: Range) => {
    const selection = selectedText(editor, epoch, range)
    if (!selection) return
    show(undefined)
    document.getSelection()?.removeAllRanges()
    annotate(selection.anchor, selection.quote)
  }
  useEffect(() => {
    const dom = editor.view.dom
    const page = dom.closest<HTMLElement>('.ink-page')!
    const selection = () => {
      const current = document.getSelection()
      if (!current?.rangeCount || current.isCollapsed) return
      const range = current.getRangeAt(0)
      if (dom.contains(range.commonAncestorContainer)) return range
    }
    function update() {
      const range = selection()
      if (!range || !range.toString().trim()) return show(undefined)
      const box = page.getBoundingClientRect()
      const rects = Array.from(range.getClientRects()).filter(r => r.width && r.bottom > box.top && r.top < box.bottom)
      if (!rects.length) return show(undefined)
      const start = rects[0], end = rects[rects.length - 1]
      const below = end.bottom + 53 < box.bottom && (start.top < box.top + 53 || box.width < 600)
      const edge = below ? end : start
      const left = Math.max(55, Math.min(box.width - 55, (edge.left + edge.right) / 2 - box.left))
      const top = below ? end.bottom + 8 : Math.max(box.top + 4, start.top - 48)
      show({ left, top, range: range.cloneRange() })
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') show(undefined)
      if (event.isComposing || !event.altKey || !(event.metaKey || event.ctrlKey) || event.code !== 'KeyM') return
      const range = selection()
      if (!range) return
      event.preventDefault()
      send(range)
    }
    document.addEventListener('selectionchange', update)
    page.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('selectionchange', update)
      page.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      window.removeEventListener('keydown', key)
    }
  }, [editor, epoch, annotate])
  if (!button) return null
  return <button type="button" className="ink-comment-action" aria-label="评论选中文字"
    title="评论选中文字 · ⌘ / Ctrl + Alt + M" aria-keyshortcuts="Meta+Alt+M Control+Alt+M"
    style={{ left: button.left, top: button.top }}
    onPointerDown={event => event.preventDefault()} onClick={() => send(button.range)}>
    <Message trigger="auto" size={17} />评论
  </button>
}

export default function Document(workspace: Workspace) {
  const { doc, readOnly, awareness, project, publishedId } = workspace
  const [dialog, setDialog] = useState<'link' | 'embed'>()
  const disableTasks = ({ editor }: { editor: Editor }) => {
    if (readOnly) editor.view.dom.querySelectorAll('input[type="checkbox"]:not([disabled])')
      .forEach(box => box.setAttribute('disabled', ''))
  }
  const editor = useEditor({
    editable: !readOnly,
    extensions: [
      ...writingExtensions(readOnly), Interactive,
      Collaboration.configure({ document: doc }),
      ...(awareness ? [CollaborationCaret.configure({ provider: { awareness }, user: identity(awareness.clientID) })] : []),
    ],
    editorProps: {
      attributes: { 'aria-label': '文档正文', role: readOnly ? 'document' : 'textbox', 'aria-multiline': 'true' },
      handleKeyDown: (_, event) => {
        if (readOnly || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return false
        event.preventDefault()
        setDialog('link')
        return true
      },
    },
    onCreate: disableTasks,
    onUpdate: disableTasks,
    shouldRerenderOnTransaction: true,
  }, [doc])
  const [epoch] = useState(() => nativeData(project).epoch ?? '')
  useEffect(() => editor ? documentAnchors(editor, epoch) : undefined, [editor, epoch])
  if (!editor) return null
  const close = () => setDialog(undefined)
  return <EmbedContext.Provider value={{ manifest: project.files['inkflow.json'], room: workspace.room, publishedId }}>
    <TopBar workspace={workspace}>{!readOnly && <Formatting editor={editor} open={setDialog} />}</TopBar>
    <div className="ink-page">
      <EditorContent className="ink-paper" editor={editor} />
    </div>
    {workspace.onAnnotate && <SelectionComment editor={editor} epoch={epoch} annotate={workspace.onAnnotate} />}
    {dialog === 'link' && <LinkDialog editor={editor} close={close} />}
    {dialog === 'embed' && <EmbedDialog close={close} apply={attrs => {
      action(editor, () => editor.chain().focus().insertContent([{ type: 'embed', attrs }, { type: 'paragraph' }]).run())
    }} />}
  </EmbedContext.Provider>
}
