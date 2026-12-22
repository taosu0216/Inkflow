import { useContext, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Check, ChevronDown, CircleHelp, Plus, Star, X } from 'lucide-react'
import { stands } from '../../../../src/feedback'
import { ReviewContext } from '../../../review'
import { Choice } from '../../model'
import { action } from '../action'
import { DocumentContext } from '../blocks'

const limit = 12
type Question = { options: string[]; recommend: string | null; answer: string | null }

/** The options are rewritten one at a time, on top of what is there now, so that another writer's change stays. */
function OptionList({ question, change }: { question: Question; change: (edit: (now: Question) => Partial<Question> | undefined) => void }) {
  const { options, recommend } = question
  const [adding, add] = useState(false)
  const [problem, warn] = useState('')
  const list = useRef<HTMLSpanElement>(null)
  const focus = (index: number) => requestAnimationFrame(() => list.current?.querySelectorAll('input')[index]?.focus())
  function rename(old: string, input: HTMLInputElement) {
    const next = input.value.trim()
    warn('')
    if (next === old) return
    if (!next || options.includes(next)) { input.value = old; warn(next ? '已经有这个选项了。' : ''); return }
    change(now => ({ options: now.options.map(option => option === old ? next : option),
      ...now.answer === old && { answer: next }, ...now.recommend === old && { recommend: next } }))
  }
  const remove = (old: string) => change(now => now.options.length > 2 ? { options: now.options.filter(option => option !== old),
    ...now.answer === old && { answer: null }, ...now.recommend === old && { recommend: null } } : undefined)
  function append(input: HTMLInputElement) {
    const next = input.value.trim()
    input.value = ''
    if (next && !options.includes(next)) change(now => ({ options: [...now.options, next] }))
  }
  const more = () => { if (options.length < limit) { add(true); focus(options.length) } }
  return <span ref={list} className="ink-choice-list">
    {options.map((option, index) => <span key={option}>
      <input aria-label={'第 ' + (index + 1) + ' 个选项'} autoFocus={!index} maxLength={80} defaultValue={option} onBlur={event => rename(option, event.currentTarget)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') { event.preventDefault(); rename(option, event.currentTarget); more() }
          if (event.key === 'Backspace' && !event.currentTarget.value && options.length > 2) { event.preventDefault(); remove(option); focus(Math.max(0, index - 1)) }
        }} />
      <button type="button" aria-label={'推荐' + option} title={recommend === option ? '取消推荐' : '标为推荐'} aria-pressed={recommend === option}
        onClick={() => change(now => ({ recommend: now.recommend === option ? null : option }))}><Star size={14} /></button>
      <button type="button" aria-label={'删除' + option} title="删除" disabled={options.length <= 2} onClick={() => remove(option)}><X size={14} /></button>
    </span>)}
    {adding && options.length < limit && <span><input aria-label="新选项" placeholder="新选项" maxLength={80} onBlur={event => { append(event.currentTarget); add(false) }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') { event.preventDefault(); if (event.currentTarget.value.trim()) append(event.currentTarget); else add(false) }
        if (event.key === 'Backspace' && !event.currentTarget.value) { event.preventDefault(); add(false); focus(options.length - 1) }
      }} /></span>}
    {!adding && options.length < limit && <button type="button" className="ink-item" onClick={more}><Plus size={14} /><span>选项</span></button>}
    {problem && <small role="alert">{problem}</small>}
  </span>
}

function ChoiceNode({ node, editor, updateAttributes, getPos }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const [open, toggle] = useState<'' | 'pick' | 'edit'>('')
  const [other, write] = useState('')
  const root = useRef<HTMLElement>(null), chip = useRef<HTMLButtonElement>(null)
  const { answer: written, recommend, id } = node.attrs as { answer: string | null; recommend: string | null; id: string | null }
  const review = useContext(ReviewContext)
  const said = id ? review.entry(id) : undefined
  const theirs = typeof said?.value === 'string' && stands(said, written)
  const answer = theirs ? String(said!.value) : written
  const by = theirs && !said!.mine ? said!.author + ' 选的' : ''
  const canPick = editing || !!id && review.canDecide
  const { track } = review, unanswered = review.loaded && !answer
  useEffect(() => id && review.canDecide ? track(id, unanswered) : undefined, [id, unanswered, track, review.canDecide])
  const options = String(node.attrs.options).split('\n').filter(Boolean)
  const close = (refocus?: boolean) => { toggle(''); write(''); if (refocus) requestAnimationFrame(() => chip.current?.focus()) }
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      if (root.current?.contains(event.target as globalThis.Node)) return
      // A field being typed in saves as it loses the focus.
      const field = document.activeElement
      if (field instanceof HTMLInputElement && root.current?.contains(field)) field.blur()
      close()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open])
  useEffect(() => {
    if (open !== 'pick') return
    root.current?.querySelector<HTMLElement>('.ink-options .ink-item[aria-pressed="true"], .ink-options .ink-item')?.focus({ preventScroll: true })
  }, [open])
  function pick(value: string | null, keyboard: boolean) {
    // An editor writes into the text, where it can be undone. Anyone else's answer stays beside it.
    if (editing) action(editor, () => updateAttributes({ answer: value }))
    if (id && review.canDecide) void review.decide(id, 'answer', value, undefined, editing ? value : written)
    close(keyboard)
  }
  const change = (edit: (now: Question) => Partial<Question> | undefined) => {
    const now = editor.state.doc.nodeAt(getPos()!)!.attrs
    const next = edit({ options: String(now.options).split('\n').filter(Boolean), recommend: now.recommend, answer: now.answer })
    if (next) action(editor, () => updateAttributes({ ...next, ...next.options && { options: next.options.join('\n') } }))
  }
  return <NodeViewWrapper as="span" ref={root} className="ink-choice" contentEditable={false} data-answered={!!answer || undefined}
    onKeyDown={(event: KeyboardEvent) => {
      event.stopPropagation()
      if (event.key === 'Escape' && open) { event.preventDefault(); if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); close(true) }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' || !open) return
      event.preventDefault()
      const items = [...root.current!.querySelectorAll<HTMLElement>(open === 'edit' ? '.ink-options input' : '.ink-options .ink-item, .ink-options input')]
      const at = items.indexOf(document.activeElement as HTMLElement)
      items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
    }}>
    {canPick ? <button type="button" ref={chip} aria-haspopup="true" aria-expanded={!!open} aria-label={answer ? '已选：' + answer : '待选择'} title={by || undefined}
      onClick={() => open ? close() : toggle('pick')}>
      {answer ? <Check size={13} strokeWidth={2.4} /> : <CircleHelp size={13} strokeWidth={2} />}{answer || '待选择'}<ChevronDown size={13} />
    </button> : <b>{answer || '待选择'}</b>}
    {open === 'pick' && canPick && <span className="ink-menu ink-options" role="group" aria-label="选项">
      {options.map(option => <button type="button" key={option} className="ink-item" aria-pressed={option === answer} onClick={event => pick(option, !event.detail)}>
        <span>{option}</span>{option === recommend && <em>推荐</em>}{option === answer && <Check size={15} />}
      </button>)}
      <form onSubmit={event => { event.preventDefault(); if (other.trim()) pick(other.trim().slice(0, 200), true) }}>
        <input aria-label="其他答案" placeholder="其他答案" value={other} maxLength={200} onChange={event => write(event.target.value)} />
      </form>
      <span className="ink-options-more">
        {by && <small>{by}</small>}
        {answer && (editing || answer !== written) && <button type="button" onClick={event => pick(null, !event.detail)}>清除选择</button>}
        {editing && <button type="button" onClick={() => toggle('edit')}>编辑选项</button>}
      </span>
    </span>}
    {open === 'edit' && editing && <span className="ink-menu ink-options" role="group" aria-label="编辑选项">
      <OptionList question={{ options, recommend, answer: written }} change={change} />
    </span>}
  </NodeViewWrapper>
}

export const RichChoice = Choice.extend({ addNodeView: () => ReactNodeViewRenderer(ChoiceNode) })
