import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { ArrowUp } from 'lucide-react'
import type { Said } from '../talk'
import { agentLogo } from '../native/logos'
import { naming, when } from './discussion'

const tints = ['#c23b22', '#2f6db3', '#2c7d59', '#7a55b0', '#b5651d', '#0f7f8a']
const tint = (name: string) => tints[[...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0) % tints.length]

/** Where a comment or an answer is written, beside the words it is about. */
export function Entry({ label, placeholder, names, pending, focus, send, cancel, text, write }: {
  label: string
  placeholder: string
  names: string[]
  pending: boolean
  focus?: unknown
  send: () => void
  cancel?: () => void
  text: string
  write: (text: string) => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { if (focus) field.current?.focus({ preventScroll: true }) }, [focus])
  const { typed = '', people = [] } = naming(text, names) ?? {}
  const pick = (name: string) => { write(text.slice(0, text.length - typed.length) + name + ' '); field.current?.focus() }
  function key(event: KeyboardEvent) {
    event.stopPropagation()
    if (event.key === 'Escape') cancel?.()
    if (event.key === 'Tab' && people.length && !event.shiftKey) { event.preventDefault(); return pick(people[0]) }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (text.trim()) send()
    }
  }
  return <div className="if-entry">
    <textarea ref={field} aria-label={label} placeholder={placeholder} rows={1} maxLength={2000} value={text} disabled={pending}
      onChange={event => write(event.target.value)} onKeyDown={key} />
    <button type="button" className="if-send" aria-label={label === '评论内容' ? '发送' : '发送回复'} title="发送 · Enter" disabled={!text.trim() || pending} onClick={send}>
      <ArrowUp size={16} strokeWidth={2.2} /></button>
    {people.length > 0 && <div className="if-people">{people.map(name => <button type="button" key={name}
      onClick={() => pick(name)}>@{name}</button>)}</div>}
  </div>
}

type Unsending = { again: (item: Said) => void; drop: (item: Said) => void }
/** The words stay where they were written until they are sent or thrown away. */
export function Unsent({ item, unsent }: { item: Said; unsent: Unsending }) {
  if (!item.failed) return
  return <small className="if-unsent" role="alert">没有发出。{item.failed}
    <span><button type="button" className="if-quiet" onClick={() => unsent.again(item)}>重试</button>
      <button type="button" className="if-quiet" onClick={() => unsent.drop(item)}>删除</button></span></small>
}

/** What was said in one discussion. `left` counts the answers folded away after the first. */
export function Messages({ items, left = 0, unsent }: { items: Said[]; left?: number; unsent: Unsending }) {
  return <>{items.map((item, index) => <div className="if-message" key={item.id} data-sending={item.sending}>
    {item.agent && agentLogo(item.author) ? <img className="if-logo" src={agentLogo(item.author)} alt="" />
      : <b aria-hidden="true" className={item.agent ? 'is-agent' : undefined} style={{ background: tint(item.author) }}>{[...item.author][0]}</b>}
    <div><strong>{item.author}</strong> <time dateTime={item.createdAt}>{when(item.createdAt)}</time><p>{item.text}</p>
      <Unsent item={item} unsent={unsent} />
      {index === 0 && left > 0 && <small>还有 {left} 条回复</small>}</div>
  </div>)}</>
}
