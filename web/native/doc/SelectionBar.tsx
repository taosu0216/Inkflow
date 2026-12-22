import { NodeSelection } from '@tiptap/pm/state'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { CellSelection } from '@tiptap/pm/tables'
import { AlignCenter, AlignRight, Bold, Code, Highlighter, Italic, Link, MessageSquareText, Strikethrough, Underline } from 'lucide-react'
import { selectedText } from '../anchors'
import { Tool, type Workspace } from '../toolbar'
import { format } from './action'

const marks = [
  ['bold', '将所选文字加粗', Bold], ['italic', '将所选文字设为斜体', Italic], ['underline', '给所选文字加下划线', Underline],
  ['strike', '给所选文字加删除线', Strikethrough], ['highlight', '高亮所选文字', Highlighter], ['code', '将所选文字设为行内代码', Code],
] as const

/** Appears over selected text. A commenter sees only the comment button. */
export function SelectionBar({ editor, epoch, editing, link, annotate }: {
  editor: Editor
  epoch: string
  editing: boolean
  link: () => void
  annotate?: Workspace['onAnnotate']
}) {
  const [target, show] = useState<{ start: DOMRect; end: DOMRect; range: Range }>()
  const [place, setPlace] = useState<{ left: number; top: number }>()
  const bar = useRef<HTMLDivElement>(null)

  const send = (range: Range) => {
    const selection = annotate && selectedText(editor, epoch, range)
    if (!selection) return
    show(undefined)
    document.getSelection()?.removeAllRanges()
    // The comment field may load a moment later. Typing must not reach the document meanwhile.
    editor.view.dom.blur()
    annotate(selection.anchor, selection.quote)
  }

  useEffect(() => {
    if (!editing && !annotate) return show(undefined)
    const dom = editor.view.dom
    const page = dom.closest<HTMLElement>('.ink-page')!
    let pressed = false
    const selection = () => {
      const current = document.getSelection()
      if (!current?.rangeCount || current.isCollapsed) return
      const range = current.getRangeAt(0)
      // Text inside a question or a code menu isn't part of the author's prose.
      const inside = range.commonAncestorContainer
      const element = inside instanceof Element ? inside : inside.parentElement
      if (dom.contains(inside) && !element?.closest('.ink-code-bar,.ink-choice,.ink-embed')) return range
    }
    function update() {
      const range = selection()
      if (!range || !range.toString().trim() || editor.state.selection instanceof CellSelection ||
        editor.state.selection instanceof NodeSelection) return show(undefined)
      const box = page.getBoundingClientRect()
      const rects = Array.from(range.getClientRects()).filter(r => r.width && r.bottom > box.top && r.top < box.bottom)
      if (!rects.length) return show(undefined)
      // Moving a toolbar under an active drag would interrupt the selection.
      if (pressed) return
      show({ start: rects[0], end: rects[rects.length - 1], range: range.cloneRange() })
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') show(undefined)
      if (!annotate || event.isComposing || !event.altKey || !(event.metaKey || event.ctrlKey) || event.code !== 'KeyM') return
      const range = selection()
      if (!range) return
      event.preventDefault()
      send(range)
    }
    const down = (event: PointerEvent) => { pressed = event.pointerType === 'mouse' && dom.contains(event.target as Node) }
    const up = () => { if (pressed) { pressed = false; requestAnimationFrame(update) } }
    document.addEventListener('selectionchange', update)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    page.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('selectionchange', update)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
      page.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      window.removeEventListener('keydown', key)
    }
  }, [editor, epoch, editing, annotate])

  useLayoutEffect(() => {
    const node = bar.current, frame = node?.closest('.ink-native')?.getBoundingClientRect()
    const page = node?.closest('.ink-native')?.querySelector('.ink-page')?.getBoundingClientRect()
    if (!target || !node || !frame || !page) return
    const { start, end } = target
    // A phone's own selection menu sits above the text.
    const below = end.bottom + node.offsetHeight + 12 < page.bottom && (start.top < page.top + node.offsetHeight + 12 || page.width < 600)
    const edge = below ? end : start
    setPlace({
      left: Math.max(8, Math.min((edge.left + edge.right) / 2 - frame.left - node.offsetWidth / 2, frame.width - node.offsetWidth - 8)),
      top: below ? end.bottom - frame.top + 8 : Math.max(page.top - frame.top + 4, start.top - frame.top - node.offsetHeight - 8),
    })
  }, [target])

  if (!target) return null
  // Code and the plain fields of a block take no styles.
  const code = !!editor.state.selection.$from.parent.type.spec.code
  return <div ref={bar} className="ink-bar" role="group" aria-label="所选文字" style={place ?? { visibility: 'hidden' }}
    onPointerDown={event => event.preventDefault()}>
    {editing && !code && <>
      {marks.map(([mark, label, Icon]) => <Tool key={mark} icon={Icon} label={label} active={editor.isActive(mark)}
        onClick={() => format(editor, chain => chain.toggleMark(mark))} />)}
      <Tool icon={Link} label="给所选文字加链接" active={editor.isActive('link')} onClick={link} />
      <i />
      <Tool icon={AlignCenter} label="所选段落居中" active={editor.isActive({ textAlign: 'center' })} onClick={() => format(editor, chain => chain.toggleTextAlign('center'))} />
      <Tool icon={AlignRight} label="所选段落右对齐" active={editor.isActive({ textAlign: 'right' })} onClick={() => format(editor, chain => chain.toggleTextAlign('right'))} />
    </>}
    {annotate && <>
      {editing && !code && <i />}
      <button type="button" className="ink-tool ink-comment-action" aria-label="评论选中文字" title="评论选中文字 · ⌘ / Ctrl + Alt + M"
        aria-keyshortcuts="Meta+Alt+M Control+Alt+M" onClick={() => send(target.range)}>
        <MessageSquareText size={16} />评论
      </button>
    </>}
  </div>
}
