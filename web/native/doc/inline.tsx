import { useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { kindIcons } from '../../shell/kinds'
import { agentLogo } from '../logos'
import { Cite, Day, Mention, Work } from '../model'
import { action } from './action'
import { CiteNode } from './Cite'
import { DocumentContext } from './blocks'
import { dayOf, dayText, shift, showDay } from './days'

export function Calendar({ value, pick, close }: { value: string; pick: (value: string) => void; close: () => void }) {
  const [at, move] = useState(() => dayOf(value))
  const root = useRef<HTMLSpanElement>(null), today = dayText(new Date()), moved = useRef(true)
  const first = new Date(at.getFullYear(), at.getMonth(), 1), start = shift(first, -((first.getDay() + 6) % 7))
  const month = (step: number) => move(new Date(at.getFullYear(), at.getMonth() + step, Math.min(at.getDate(), new Date(at.getFullYear(), at.getMonth() + step + 1, 0).getDate())))
  // Near the foot of the page it opens upwards, and near the right edge it moves left.
  useLayoutEffect(() => {
    // Inside another window, such as a todo's, that window already keeps it in view.
    const node = root.current!, frame = node.closest('.ink-page')
    if (!frame) return
    const box = node.getBoundingClientRect(), page = frame.getBoundingClientRect()
    const bottom = Math.min(page.bottom, window.visualViewport?.height ?? page.bottom)
    if (box.right > page.right - 8) node.style.marginLeft = page.right - 8 - box.right + 'px'
    if (box.bottom <= bottom - 8) return
    const line = node.parentElement!.getBoundingClientRect()
    if (line.top - box.height - 6 > page.top) node.dataset.up = ''
    else node.scrollIntoView({ block: 'nearest' })
  }, [])
  // Focus follows the arrows through the days, never the month buttons.
  useLayoutEffect(() => { if (moved.current) root.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true }); moved.current = false }, [at])
  useEffect(() => {
    const outside = (event: Event) => { if (!root.current?.parentElement?.contains(event.target as globalThis.Node)) close() }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [close])
  function key(event: KeyboardEvent) {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); return close() }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
    if (!step || !(event.target as HTMLElement).closest('[role="grid"]')) return
    event.preventDefault()
    moved.current = true
    move(shift(at, step))
  }
  const monday = shift(new Date(), 7 - (new Date().getDay() + 6) % 7)
  return <span ref={root} className="ink-menu ink-calendar" role="dialog" aria-label="选择日期" onKeyDown={key}>
    <span className="ink-quick">{([['今天', new Date()], ['明天', shift(new Date(), 1)], ['下周一', monday]] as const).map(([name, date]) =>
      <button type="button" key={name} onClick={() => pick(dayText(date))}>{name}</button>)}</span>
    <span className="ink-month"><button type="button" aria-label="上个月" onClick={() => month(-1)}><ChevronLeft size={16} /></button>
      <b aria-live="polite">{at.getFullYear()} 年 {at.getMonth() + 1} 月</b>
      <button type="button" aria-label="下个月" onClick={() => month(1)}><ChevronRight size={16} /></button></span>
    <span className="ink-days" role="grid" aria-label="日期">
      {[...'一二三四五六日'].map(name => <i key={name}>{name}</i>)}
      {Array.from({ length: 42 }, (_, index) => shift(start, index)).map(date => {
        const text = dayText(date)
        return <button type="button" key={text} tabIndex={text === dayText(at) ? 0 : -1} aria-label={showDay(text)} aria-pressed={text === value}
          data-today={text === today || undefined} data-outside={date.getMonth() !== at.getMonth() || undefined} onClick={() => pick(text)}>{date.getDate()}</button>
      })}
    </span>
  </span>
}

function DayNode({ node, editor, updateAttributes }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext), value = String(node.attrs.value)
  const [open, toggle] = useState(false)
  const name = /^\d{4}-\d{2}-\d{2}$/.test(value) ? showDay(value) : value
  const close = () => { toggle(false); editor.commands.focus() }
  // Only an open to-do shows a date as late. In a sentence it is just a day.
  const today = dayText(new Date()), due = value < today ? 'past' : value === today ? 'today' : undefined
  return <NodeViewWrapper as="span" className="ink-day" data-due={due} contentEditable={false}>
    {editing ? <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={name + '，点击更改'} onClick={() => toggle(!open)}><CalendarDays size={13} />{name}</button>
      : <time dateTime={value}><CalendarDays size={13} />{name}</time>}
    {open && editing && <Calendar value={value} close={() => toggle(false)} pick={next => { action(editor, () => updateAttributes({ value: next })); close() }} />}
  </NodeViewWrapper>
}

function MentionNode({ node }: ReactNodeViewProps) {
  const { name, id } = node.attrs as { name: string; id: string | null }, logo = id === 'agent' ? agentLogo(name) : undefined
  return <NodeViewWrapper as="span" className="ink-mention" data-agent={id === 'agent' || undefined} contentEditable={false}>
    {logo ? <img src={logo} alt="" /> : '@'}{name}
  </NodeViewWrapper>
}

function WorkNode({ node }: ReactNodeViewProps) {
  const { id, title, kind } = node.attrs as { id: string; title: string; kind: keyof typeof kindIcons | null }, Icon = kindIcons[kind ?? 'document'] ?? kindIcons.document
  return <NodeViewWrapper as="span" className="ink-work" contentEditable={false}><a href={'/room/' + id} target="_blank" rel="noopener" data-here><Icon size={15} strokeWidth={1.75} />{title}</a></NodeViewWrapper>
}

export const inlineNodes = [
  Mention.extend({ addNodeView: () => ReactNodeViewRenderer(MentionNode, { as: 'span' }) }),
  Work.extend({ addNodeView: () => ReactNodeViewRenderer(WorkNode, { as: 'span' }) }),
  Day.extend({ addNodeView: () => ReactNodeViewRenderer(DayNode, { as: 'span' }) }),
  Cite.extend({ addNodeView: () => ReactNodeViewRenderer(CiteNode, { as: 'span' }) }),
]
