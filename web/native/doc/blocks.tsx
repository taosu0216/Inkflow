import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'
import { Check, ChevronDown, CircleHelp, CodeXml, Copy, GripVertical, Info, Lightbulb, Plus, Trash2, TriangleAlert } from 'lucide-react'
import type { Project } from '../../../src/domain'
import { Preview } from '../../Preview'
import { Callout, Choice, Embed, type Tone } from '../model'
import { Tool, type Workspace } from '../toolbar'
import { ReviewContext } from '../../review'
import { stands } from '../../../src/feedback'
import { action } from './action'
import { Diagram, type FlowEdit } from './Flowchart'
import { fresh } from './fresh'
import { changed, useDraft } from './merge'

type Surroundings = { manifest?: string; publishedId?: string; room?: Workspace['room']; editing: boolean; dark: boolean
  /** Uploads files and puts them where the caret is, or at a position. */
  place?: (files: File[], at?: number) => void }
export const DocumentContext = createContext<Surroundings>({ editing: false, dark: false })

export function EmbedPreview({ html, height, demo }: { html: string; height: number; demo?: boolean }) {
  const { manifest, publishedId, room } = useContext(DocumentContext)
  const project = useMemo<Project>(() => {
    const files: Project['files'] = { 'index.html': html }
    if (manifest) files['inkflow.json'] = manifest
    return { kind: 'html', title: '交互内容', files }
  }, [html, manifest])
  return <div className="ink-embed-preview" style={{ height }}>
    <Preview project={project} room={demo || publishedId ? undefined : room} publishedId={demo ? undefined : publishedId} />
  </div>
}

export function Dialog({ label, close, children }: { label: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="ink-dialog" aria-label={label} onCancel={close}
    onKeyDown={e => e.stopPropagation()}
    onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
    <div><h2>{label}</h2>{children}</div>
  </dialog>
}

const clampHeight = (value: number) => Math.max(80, Math.min(1600, Math.round(value) || 220))

/** The snippet's source, typed or pasted in place. */
function Source({ html, save, finish, remove, preview }: { html: string; save: (html: string) => void; finish: () => void; remove: () => void; preview: (html: string) => void }) {
  const [draft, change, commit] = useDraft(html, save)
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { const area = box.current!; area.style.height = '0'; area.style.height = Math.min(area.scrollHeight + 2, 320) + 'px' }, [draft])
  useEffect(() => { const timer = setTimeout(() => preview(draft), 300); return () => clearTimeout(timer) }, [draft, preview])
  useEffect(() => {
    // Freshly put in, so the next thing is to paste.
    if (!fresh.embed) return
    fresh.embed = false
    box.current!.focus({ preventScroll: true })
  }, [])
  return <textarea ref={box} className="ink-embed-source" aria-label="HTML" placeholder="粘贴一段 HTML" spellCheck={false} maxLength={60_000} value={draft}
    onChange={event => change(event.target.value)} onBlur={commit} onKeyDown={event => {
      event.stopPropagation()
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape' || event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); commit(); finish() }
      if (event.key === 'Backspace' && !draft) { event.preventDefault(); remove() }
    }} />
}

function EmbedNode({ node, editor, updateAttributes, deleteNode, getPos }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const html = typeof node.attrs.html === 'string' ? node.attrs.html : ''
  const height = clampHeight(Number(node.attrs.height))
  const [coding, code] = useState(() => !html)
  const [preview, show] = useState(html)
  useEffect(() => show(html), [html])
  const [dragged, drag] = useState<number>()
  const start = useRef(0)
  function resize(event: PointerEvent<HTMLDivElement>) {
    if (event.type === 'pointerdown') {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      start.current = event.clientY - height
      drag(height)
    } else if (dragged === undefined) return
    else if (event.type === 'pointermove') drag(clampHeight(event.clientY - start.current))
    else {
      // Peers receive one height after the gesture, not every intermediate pixel.
      if (dragged !== height) action(editor, () => updateAttributes({ height: dragged }))
      drag(undefined)
    }
  }
  function save(next: string) {
    const pos = editor.isDestroyed ? undefined : getPos()
    if (pos !== undefined && editor.state.doc.nodeAt(pos)?.type.name === 'embed') action(editor, () => updateAttributes({ html: next }))
  }
  // An empty block means nothing to someone reading.
  if (!editing && !html) return <NodeViewWrapper hidden />
  const source = editing && (coding || !html)
  return <NodeViewWrapper contentEditable={false} className="ink-embed" data-resizing={dragged !== undefined || undefined}>
    {editing && <div className="ink-embed-actions">
      <span data-drag-handle="" title="拖动网页片段"><GripVertical size={15} />网页片段</span>
      <Tool icon={CodeXml} label="网页片段的代码" active={source} onClick={() => code(!source)} />
      <Tool icon={Trash2} label="删除网页片段" onClick={() => action(editor, deleteNode)} />
    </div>}
    {source && <Source html={html} save={save} preview={show} finish={() => { code(false); editor.commands.focus(getPos()! + node.nodeSize + 1) }}
      remove={() => { action(editor, deleteNode); editor.commands.focus() }} />}
    {!!preview.trim() && <>
      <EmbedPreview html={preview} height={dragged ?? height} />
      {editing && <div className="ink-embed-size" role="separator" aria-orientation="horizontal" aria-label="拖动改变大小"
        aria-valuenow={dragged ?? height} aria-valuemin={80} aria-valuemax={1600} tabIndex={0}
        onPointerDown={resize} onPointerMove={resize} onPointerUp={resize} onPointerCancel={() => drag(undefined)}
        onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          action(editor, () => updateAttributes({ height: clampHeight(height + (event.key === 'ArrowDown' ? 20 : -20)) }))
        }} />}
    </>}
  </NodeViewWrapper>
}

const tones: [Tone, string, typeof Info][] = [['note', '说明', Info], ['tip', '建议', Lightbulb], ['warning', '注意', TriangleAlert]]

function CalloutNode({ node, editor, updateAttributes }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const index = Math.max(0, tones.findIndex(([tone]) => tone === node.attrs.tone))
  const [tone, label, Icon] = tones[index]
  const next = tones[(index + 1) % tones.length]
  return <NodeViewWrapper as="aside" className="ink-callout" data-tone={tone}>
    <button type="button" contentEditable={false} className="ink-tone" disabled={!editing} aria-label={'提示类型：' + label}
      title={editing ? '换成' + next[1] : label} onMouseDown={event => event.preventDefault()}
      onClick={() => action(editor, () => updateAttributes({ tone: next[0] }))}>
      <Icon size={17} strokeWidth={1.9} />
    </button>
    <NodeViewContent />
  </NodeViewWrapper>
}

type Question = { options: string; recommend: string | null }

function ChoiceDialog({ initial, apply, close }: { initial: Question; apply: (question: Question) => void; close: () => void }) {
  const [rows, write] = useState(() => initial.options.split('\n').map((text, key) => ({ text, key })))
  const [recommend, prefer] = useState(() => rows.find(row => row.text === initial.recommend)?.key)
  const next = useRef(rows.length), list = useRef<HTMLOListElement>(null)
  const focus = (index: number) => requestAnimationFrame(() => list.current?.querySelectorAll('input')[index]?.focus())
  const options = rows.map(row => row.text.trim()).filter(Boolean), problem = new Set(options).size !== options.length ? '有两个选项一样。' : ''
  const add = (index: number, texts = ['']) => { write(old => [...old.slice(0, index), ...texts.map(text => ({ text, key: next.current++ })), ...old.slice(index)].slice(0, 12)); focus(index + texts.length - 1) }
  return <Dialog label="编辑选项" close={close}>
    <form onSubmit={event => {
      event.preventDefault()
      apply({ options: options.join('\n'), recommend: rows.find(row => row.key === recommend)?.text.trim() || null })
      close()
    }}>
      <ol ref={list} className="ink-rows">{rows.map((row, index) => <li key={row.key}>
        <input aria-label={'第 ' + (index + 1) + ' 个选项'} autoFocus={!index} maxLength={80} value={row.text} placeholder="选项" onChange={event => write(old => old.map(item => item.key === row.key ? { ...item, text: event.target.value } : item))}
          onPaste={event => {
            const lines = event.clipboardData.getData('text').split(/\r?\n/).map(line => line.trim().slice(0, 80)).filter(Boolean)
            if (lines.length < 2) return
            event.preventDefault()
            write(old => old.map(item => item.key === row.key ? { ...item, text: item.text || lines.shift()! } : item))
            add(index + 1, lines)
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) { event.preventDefault(); if (row.text.trim() && rows.length < 12) add(index + 1) }
            if (event.key === 'Backspace' && !row.text && rows.length > 2) { event.preventDefault(); write(old => old.filter(item => item.key !== row.key)); focus(Math.max(0, index - 1)) }
          }} />
        <button type="button" aria-pressed={recommend === row.key} onClick={() => prefer(recommend === row.key ? undefined : row.key)}>推荐</button>
        <button type="button" aria-label={'删除第 ' + (index + 1) + ' 个选项'} disabled={rows.length <= 2} onClick={() => write(old => old.filter(item => item.key !== row.key))}><Trash2 size={15} /></button>
      </li>)}</ol>
      {rows.length < 12 && <button type="button" className="ink-add" onClick={() => add(rows.length)}><Plus size={15} />添加选项</button>}
      {problem && <p role="alert">{problem}</p>}
      <footer><button type="button" onClick={close}>取消</button><button type="submit" disabled={options.length < 2 || !!problem}>应用</button></footer>
    </form>
  </Dialog>
}

function ChoiceNode({ node, editor, updateAttributes }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const [open, toggle] = useState(false)
  const [rewriting, rewrite] = useState(false)
  const [other, write] = useState('')
  const root = useRef<HTMLElement>(null)
  const { answer: written, recommend, id } = node.attrs as { answer: string | null; recommend: string | null; id: string | null }
  const review = useContext(ReviewContext)
  const said = id ? review.entry(id) : undefined
  const answer = typeof said?.value === 'string' && stands(said, written) ? said.value : written
  const canPick = editing || !!id && review.canDecide
  const { track } = review, unanswered = review.loaded && !answer
  useEffect(() => id && review.canDecide ? track(id, unanswered) : undefined, [id, unanswered, track, review.canDecide])
  const options = String(node.attrs.options).split('\n').filter(Boolean)
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (!root.current?.contains(event.target as globalThis.Node)) toggle(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  function pick(value: string | null) {
    // An editor writes into the text, where it can be undone. Anyone else's answer stays beside it.
    if (editing) action(editor, () => updateAttributes({ answer: value }))
    if (id && review.canDecide) void review.decide(id, 'answer', value, undefined, editing ? value : written)
    toggle(false)
    write('')
  }
  return <NodeViewWrapper as="span" ref={root} className="ink-choice" contentEditable={false} data-answered={!!answer || undefined}
    onKeyDown={(event: React.KeyboardEvent) => {
      event.stopPropagation()
      if (event.key === 'Escape') toggle(false)
    }}>
    {canPick ? <button type="button" aria-haspopup="true" aria-expanded={open} aria-label={answer ? '已选：' + answer : '待选择'}
      onClick={() => toggle(!open)}>
      {answer ? <Check size={13} strokeWidth={2.4} /> : <CircleHelp size={13} strokeWidth={2} />}{answer || '待选择'}<ChevronDown size={13} />
    </button> : <b>{answer || '待选择'}</b>}
    {open && canPick && <span className="ink-menu ink-options" role="group" aria-label="选项">
      {options.map(option => <button type="button" key={option} className="ink-item" aria-pressed={option === answer} onClick={() => pick(option)}>
        <span>{option}</span>{option === recommend && <em>推荐</em>}{option === answer && <Check size={15} />}
      </button>)}
      <form onSubmit={event => { event.preventDefault(); if (other.trim()) pick(other.trim().slice(0, 200)) }}>
        <input aria-label="其他答案" placeholder="其他答案，按回车确认" value={other} maxLength={200} onChange={event => write(event.target.value)} />
      </form>
      <span className="ink-options-more">
        {answer && (editing || answer !== written) && <button type="button" onClick={() => pick(null)}>清除选择</button>}
        {editing && <button type="button" onClick={() => { toggle(false); rewrite(true) }}>编辑选项</button>}
      </span>
    </span>}
    {rewriting && <ChoiceDialog initial={{ options: options.join('\n'), recommend }} close={() => rewrite(false)}
      apply={question => action(editor, () => updateAttributes(question))} />}
  </NodeViewWrapper>
}

const languages: [string, string][] = [
  ['', '纯文本'], ['mermaid', '流程图'], ['bash', 'Shell'], ['c', 'C'], ['cpp', 'C++'], ['csharp', 'C#'], ['css', 'CSS'], ['diff', 'Diff'],
  ['go', 'Go'], ['graphql', 'GraphQL'], ['ini', 'INI / TOML'], ['java', 'Java'], ['javascript', 'JavaScript'], ['json', 'JSON'],
  ['kotlin', 'Kotlin'], ['markdown', 'Markdown'], ['php', 'PHP'], ['python', 'Python'], ['ruby', 'Ruby'], ['rust', 'Rust'],
  ['sql', 'SQL'], ['swift', 'Swift'], ['typescript', 'TypeScript'], ['xml', 'HTML / XML'], ['yaml', 'YAML'],
]
const aliases: Record<string, string> = { js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python',
  sh: 'bash', shell: 'bash', zsh: 'bash', html: 'xml', yml: 'yaml', md: 'markdown', rs: 'rust', toml: 'ini' }

function CodeNode({ node, editor, updateAttributes, getPos, deleteNode }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const [copied, mark] = useState(false)
  const [source, reveal] = useState(false)
  const raw = String(node.attrs.language ?? '')
  const language = aliases[raw] ?? raw
  const diagram = language === 'mermaid'
  // Diagram text is folded away until the caret is in it. Typing must never land in hidden text.
  const [inside, enter] = useState(false)
  useEffect(() => {
    if (!diagram) return
    const update = () => {
      const pos = getPos(), { from, to } = editor.state.selection
      const size = pos === undefined ? 0 : editor.state.doc.nodeAt(pos)?.nodeSize ?? 0
      enter(editor.isEditable && pos !== undefined && from > pos && to < pos + size)
    }
    update()
    editor.on('selectionUpdate', update)
    return () => { editor.off('selectionUpdate', update) }
  }, [diagram, editor, getPos])
  const code = !diagram || source || (editing && inside)
  const flow: FlowEdit = {
    read: () => { const pos = getPos(); return pos === undefined ? '' : editor.state.doc.nodeAt(pos)?.textContent ?? '' },
    write(next) {
      const pos = getPos()
      if (pos === undefined) return
      // Only the letters that differ are replaced, so what others type elsewhere in the text stays.
      const { from, to, text } = changed(flow.read(), next)
      action(editor, () => editor.view.dispatch(editor.state.tr.insertText(text, pos + 1 + from, pos + 1 + to)))
    },
    undo: redo => { if (redo) editor.commands.redo(); else editor.commands.undo() },
    leave: () => { const pos = getPos(); if (pos !== undefined) editor.commands.focus(pos + editor.state.doc.nodeAt(pos)!.nodeSize + 1) },
    remove: () => { action(editor, deleteNode); editor.commands.focus() },
  }
  return <NodeViewWrapper className="ink-code" data-diagram={diagram || undefined}>
    <div className="ink-code-bar" contentEditable={false}>
      {editing ? <label><select aria-label="代码语言" value={language} onChange={event => action(editor, () => updateAttributes({ language: event.target.value || null }))}>
        {!languages.some(([id]) => id === language) && <option value={language}>{language}</option>}
        {languages.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select><ChevronDown size={12} /></label> : <span>{languages.find(([id]) => id === language)?.[1] ?? language}</span>}
      {diagram && <button type="button" onClick={() => reveal(!source)} aria-pressed={source}>代码</button>}
      <button type="button" aria-label="复制代码" title="复制代码" onClick={() => {
        void navigator.clipboard?.writeText(node.textContent).then(() => { mark(true); setTimeout(() => mark(false), 1400) }, () => {})
      }}>{copied ? <Check size={14} /> : <Copy size={14} />}</button>
    </div>
    <pre spellCheck={false} hidden={!code}><NodeViewContent<'code'> as="code" /></pre>
    {diagram && <div contentEditable={false}><Diagram source={node.textContent} edit={editing ? flow : undefined} /></div>}
  </NodeViewWrapper>
}

const lowlight = createLowlight(common)

export const richNodes = [
  Embed.extend({ addNodeView: () => ReactNodeViewRenderer(EmbedNode) }),

  Callout.extend({ addNodeView: () => ReactNodeViewRenderer(CalloutNode) }),
  Choice.extend({ addNodeView: () => ReactNodeViewRenderer(ChoiceNode) }),
  CodeBlockLowlight.extend({ addNodeView: () => ReactNodeViewRenderer(CodeNode) })
    .configure({ lowlight, enableTabIndentation: true, tabSize: 2 }),
]
