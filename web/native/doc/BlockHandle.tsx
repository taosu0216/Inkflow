import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { Extension } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { DragHandle } from '@tiptap/extension-drag-handle-react'
import { ArrowDown, ArrowUp, ChevronDown, CopyPlus, GripVertical, Link2, Plus, Trash2 } from 'lucide-react'
import { action, format, placeMenu } from './action'
import { blockCommands } from './commands'
import { isFolded, toggleFold } from './folding'
import { sectionLink } from './section'

type Target = { node: Node; pos: number }
type Change = 'copy' | 'delete' | 'up' | 'down'

/** Works on the nth block of the page. The keyboard stays with the block that moved or was copied. */
function changeBlock(editor: Editor, index: number, kind: Change) {
  const { doc, tr, selection } = editor.state
  if (index >= doc.childCount || kind === 'up' && !index || kind === 'down' && index === doc.childCount - 1) return
  const node = doc.child(index)
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  const inside = selection.from >= pos && selection.to <= pos + node.nodeSize
  let next = pos
  action(editor, () => {
    if (kind === 'copy') { next = pos + node.nodeSize; tr.insert(next, node) }
    else if (kind === 'delete') {
      if (doc.childCount === 1) tr.replaceWith(0, doc.content.size, editor.schema.nodes.paragraph.create())
      else tr.delete(pos, pos + node.nodeSize)
    } else {
      const other = doc.child(index + (kind === 'up' ? -1 : 1))
      if (kind === 'up') { next = pos - other.nodeSize; tr.insert(pos + node.nodeSize, other).delete(next, pos) }
      else { next = pos + other.nodeSize; tr.delete(pos + node.nodeSize, pos + node.nodeSize + other.nodeSize).insert(pos, other) }
    }
    if (kind !== 'delete' && inside) tr.setSelection(selection instanceof NodeSelection ? NodeSelection.create(tr.doc, next)
      : TextSelection.between(tr.doc.resolve(next + selection.anchor - pos), tr.doc.resolve(next + selection.head - pos)))
    editor.view.dispatch(tr.scrollIntoView())
  })
}

/** The handle needs a pointer. These do the same from the keyboard. */
export const BlockKeys = Extension.create({
  name: 'blockKeys',
  addKeyboardShortcuts() {
    const run = (kind: Change) => () => {
      if (!this.editor.isEditable) return false
      changeBlock(this.editor as Editor, this.editor.state.selection.$from.index(0), kind)
      return true
    }
    return { 'Mod-Shift-ArrowUp': run('up'), 'Mod-Shift-ArrowDown': run('down'), 'Mod-d': run('copy') }
  },
})

export function BlockHandle({ editor }: { editor: Editor }) {
  const target = useRef<Target | undefined>(undefined)
  const [menu, open] = useState<{ rect: DOMRect; index: number; first: boolean; last: boolean }>()
  const grip = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number }>()
  const position = useMemo(() => ({ placement: 'left-start' as const }), [])
  const [copied, report] = useState('')
  const [heading, showFold] = useState<number>()
  // The extension rebuilds its plugin when this callback changes.
  const [track] = useState(() => ({ node, pos }: { node: Node | null; pos: number }) => {
    target.current = node && pos >= 0 ? { node, pos } : undefined
    showFold(node?.type.name === 'heading' && pos >= 0 ? pos : undefined)
  })

  useLayoutEffect(() => {
    report('')
    const node = list.current, frame = node?.closest('.ink-native')?.getBoundingClientRect()
    if (!menu || !node || !frame) return
    setPlace(placeMenu(menu.rect, frame, { width: node.offsetWidth, height: node.offsetHeight }))
    node.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    editor.commands.setMeta('lockDragHandle', true)
    const outside = (event: Event) => { if (!list.current?.contains(event.target as globalThis.Node) && !grip.current?.contains(event.target as globalThis.Node)) open(undefined) }
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      if (!editor.isDestroyed) editor.commands.setMeta('lockDragHandle', false)
    }
  }, [menu, editor])

  function insert() {
    const at = target.current
    if (!at) return
    const node = editor.state.doc.nodeAt(at.pos)
    if (!node) return
    const empty = node.type.name === 'paragraph' && !node.content.size
    action(editor, () => {
      const chain = editor.chain()
      const start = empty ? at.pos : at.pos + node.nodeSize
      if (!empty) chain.insertContentAt(start, { type: 'paragraph' })
      chain.setTextSelection(start + 1).insertContent('/').focus().run()
    })
  }

  /** Peers may have changed the document since the menu opened. Look the block up again. */
  function block() {
    if (!menu) return
    const { doc } = editor.state
    if (menu.index >= doc.childCount) return
    let pos = 0
    for (let i = 0; i < menu.index; i++) pos += doc.child(i).nodeSize
    return { node: doc.child(menu.index), pos }
  }

  function change(kind: Change) {
    if (menu) changeBlock(editor, menu.index, kind)
    editor.view.focus()
    open(undefined)
  }

  const chosen = block()?.node
  async function copyLink(heading: string) {
    try {
      await navigator.clipboard.writeText(sectionLink(heading))
      report('已复制')
      setTimeout(() => open(undefined), 700)
    } catch { report('没有复制成功，请允许使用剪贴板') }
  }
  return <>
    <DragHandle editor={editor} className="ink-handle" onNodeChange={track} computePositionConfig={position}>
      <button type="button" aria-label="在下方插入" title="在下方插入" onClick={insert}><Plus size={17} /></button>
      <button type="button" ref={grip} className="ink-grip" aria-label="段落操作" title="拖动可移动，点击看更多" aria-haspopup="menu" aria-expanded={!!menu}
        onClick={event => {
          const at = target.current
          if (menu || !at) return open(undefined)
          const { doc } = editor.state
          const index = doc.resolve(Math.min(at.pos, doc.content.size)).index(0)
          open({ rect: event.currentTarget.getBoundingClientRect(), index, first: index === 0, last: index === doc.childCount - 1 })
        }}><GripVertical size={16} /></button>
      {heading !== undefined && <button type="button" className="ink-fold" aria-expanded={!isFolded(editor.state, heading)}
        aria-label={isFolded(editor.state, heading) ? '展开这一节' : '折叠这一节'} title={isFolded(editor.state, heading) ? '展开这一节' : '折叠这一节'}
        onClick={() => { const at = target.current; if (at) toggleFold(editor.view, at.pos) }}><ChevronDown size={16} /></button>}
    </DragHandle>
    {menu && <div ref={list} className="ink-menu" role="menu" aria-label="段落操作" style={place ?? { visibility: 'hidden' }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); open(undefined); editor.view.focus() }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const at = items.indexOf(document.activeElement as HTMLButtonElement)
        items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
      }}>
      {/* Turning speaker notes into a paragraph would show them to every reader. */}
      {chosen?.isTextblock && chosen.type.name !== 'speakerNotes' && <>
        <small>换成</small>
        <div className="ink-convert">
          {blockCommands.filter(item => item.convert).map(item => <button type="button" role="menuitem" key={item.id} aria-label={'换成' + item.title} title={item.title}
            onClick={() => {
              const found = block()
              open(undefined)
              if (found && item.run) format(editor, chain => item.run!(chain.setTextSelection(found.pos + 1)))
            }}><item.icon size={16} strokeWidth={1.75} /></button>)}
        </div>
      </>}
      <button type="button" role="menuitem" className="ink-item" disabled={menu.first} title="⌘ / Ctrl ⇧ ↑" onClick={() => change('up')}><ArrowUp size={16} /><span>上移</span></button>
      <button type="button" role="menuitem" className="ink-item" disabled={menu.last} title="⌘ / Ctrl ⇧ ↓" onClick={() => change('down')}><ArrowDown size={16} /><span>下移</span></button>
      <button type="button" role="menuitem" className="ink-item" title="⌘ / Ctrl D" onClick={() => change('copy')}><CopyPlus size={16} /><span>复制一份</span></button>
      {chosen?.type.name === 'heading' && !!chosen.textContent.trim() && <button type="button" role="menuitem" className="ink-item"
        onClick={() => void copyLink(chosen.textContent)}><Link2 size={16} /><span aria-live="polite">{copied || '复制这一节的链接'}</span></button>}
      <button type="button" role="menuitem" className="ink-item is-danger" onClick={() => change('delete')}><Trash2 size={16} /><span>删除</span></button>
    </div>}
  </>
}
