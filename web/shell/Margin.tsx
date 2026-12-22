import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUp, Check, X } from 'lucide-react'
import type { RoomComment } from '../../src/room/types'
import type { StudioProps } from '../session'
import { locateAnchor, observeAnchors, parseAnchor, type Marker } from './anchors'
import { stack } from './geometry'
import { agentLogo } from '../native/logos'
import { naming, useDiscussion, when } from './discussion'

type Selection = { anchor: string; quote: string }
const draftId = 'draft'
const tints = ['#c23b22', '#2f6db3', '#2c7d59', '#7a55b0', '#b5651d', '#0f7f8a']
const tint = (name: string) => tints[[...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0) % tints.length]

function Entry({ label, placeholder, names, pending, focus, send, cancel, text, write }: {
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

export default function Margin({ session, selection, clear }: { session: StudioProps; selection?: Selection; clear: () => void }) {
  const { comments, error, pending, names, post, resolve, retry } = useDiscussion(session)
  const [active, activate] = useState<string>()
  const [draft, write] = useState('')
  const [replies, reply] = useState<Record<string, string>>({})
  const [places, place] = useState(new Map<string, Marker | null | undefined>())
  const [tops, arrange] = useState(new Map<string, number>())
  const column = useRef<HTMLElement>(null)
  const cards = useRef(new Map<string, HTMLElement>())
  const canWrite = session.access !== 'read'
  const threads = useMemo(() => comments?.filter(item => !item.parentId && !item.resolved) ?? [], [comments])
  const anchor = selection?.anchor

  useEffect(() => {
    if (!selection) return
    activate(draftId)
  }, [selection])

  useLayoutEffect(() => {
    const root = column.current?.closest('.if-surface')
    if (!root) return
    return observeAnchors(root, () => {
      const next = new Map<string, Marker | null | undefined>()
      threads.forEach(item => next.set(item.id, locateAnchor(root, item.anchor)))
      if (selection) next.set(draftId, locateAnchor(root, anchor))
      place(next)
    })
  }, [threads, selection, anchor])

  // Heights change while someone types a long reply, so measure instead of guessing.
  useLayoutEffect(() => {
    const layout = () => {
      const node = column.current
      if (!node) return
      const origin = node.getBoundingClientRect().top
      const items = [...cards.current].map(([id, card]) => ({ id, height: card.offsetHeight, wanted: (places.get(id)?.y ?? origin + 24) - origin - 24 }))
      const next = stack(items, active)
      arrange(old => old.size === next.size && [...next].every(([id, top]) => Math.abs((old.get(id) ?? -1) - top) < .5) ? old : next)
    }
    layout()
    const observer = new ResizeObserver(layout)
    cards.current.forEach(card => observer.observe(card))
    return () => observer.disconnect()
  }, [places, active, threads, selection])

  useLayoutEffect(() => {
    if (!CSS.highlights || typeof Highlight === 'undefined') return
    const ranges: Range[] = []
    places.forEach((marker, id) => { if (marker?.range && id !== active) ranges.push(marker.range) })
    const current = active && places.get(active)?.range
    CSS.highlights.set('ink-threads', new Highlight(...ranges))
    if (current) CSS.highlights.set('ink-discussion', new Highlight(current))
    return () => { CSS.highlights.delete('ink-threads'); CSS.highlights.delete('ink-discussion') }
  }, [places, active])

  useEffect(() => {
    const root = column.current?.closest('.if-surface')
    if (!root) return
    const click = (event: Event) => {
      const { clientX, clientY, target } = event as MouseEvent
      if (!(target instanceof Element) || !target.closest('.tiptap')) return
      const hit = [...places].find(([, marker]) => marker?.range && [...marker.range.getClientRects()]
        .some(box => clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom))
      activate(hit?.[0])
      // An empty box has nothing to lose. Written words stay until someone closes or sends them.
      if (selection && hit?.[0] !== draftId && !draft.trim()) clear()
    }
    root.addEventListener('click', click)
    return () => root.removeEventListener('click', click)
  }, [places, selection, draft, clear])

  const register = (id: string) => (node: HTMLElement | null) => {
    if (node) cards.current.set(id, node)
    else cards.current.delete(id)
  }
  const card = (id: string) => ({
    ref: register(id), className: 'if-card' + (active === id ? ' is-active' : ''),
    // A hidden field cannot take focus, and the first keystrokes belong in it.
    style: { transform: `translateY(${tops.get(id) ?? 0}px)`, ...(tops.has(id) ? {} : { opacity: 0, transition: 'none' }) },
  })

  async function send() {
    if (!draft.trim() || !await post(draft.trim(), { anchor })) return
    write('')
    activate(undefined)
    clear()
  }
  async function answer(root: RoomComment) {
    const text = replies[root.id]?.trim()
    if (text && await post(text, { parentId: root.id })) reply(old => ({ ...old, [root.id]: '' }))
  }

  return <aside className="if-ui if-margin" ref={column} aria-label="正文旁的评论">
    {error && <p role="alert">{error}<button className="if-quiet" onClick={retry}>重试</button></p>}
    {selection && <section key={draftId} {...card(draftId)} aria-label="新评论">
      <header>{selection.quote ? <blockquote>{selection.quote}</blockquote> : <small>交互块</small>}
        <button type="button" className="if-icon" aria-label="关闭评论框" title="关闭" onClick={clear}><X size={15} /></button></header>
      <Entry label="评论内容" placeholder="写下想法，用 @ 提及成员" names={names} pending={pending} focus={selection} text={draft} write={write}
        send={() => void send()} cancel={clear} />
    </section>}
    {threads.map(root => {
      const quote = parseAnchor(root.anchor)
      const messages = [root, ...(comments ?? []).filter(item => item.parentId === root.id)]
      const last = messages[messages.length - 1]
      const shown = active === root.id || messages.length < 4 ? messages : [root, last]
      return <article key={root.id} {...card(root.id)} onClick={() => activate(root.id)} onFocus={() => activate(root.id)}>
        <header>
          {quote?.kind === 'text' && quote.quote ? <blockquote>{quote.quote}</blockquote> : <small>{quote ? '交互块' : '整篇文档'}</small>}
          {canWrite && <button type="button" className="if-icon" aria-label="标记已解决" title="标记已解决" disabled={pending}
            onClick={event => { event.stopPropagation(); void resolve(root) }}><Check size={16} /></button>}
        </header>
        {root.anchor && places.get(root.id) === null && <small>原内容已删除或替换</small>}
        {shown.map((item, index) => <div className="if-message" key={item.id}>
          {item.agent && agentLogo(item.author) ? <img className="if-logo" src={agentLogo(item.author)} alt="" />
            : <b aria-hidden="true" className={item.agent ? 'is-agent' : undefined} style={{ background: tint(item.author) }}>{[...item.author][0]}</b>}
          <div><strong>{item.author}</strong> <time dateTime={item.createdAt}>{when(item.createdAt)}</time><p>{item.text}</p>
            {index === 0 && shown.length < messages.length && <small>还有 {messages.length - 2} 条回复</small>}</div>
        </div>)}
        {canWrite && active === root.id && <Entry label="回复内容" placeholder="回复" names={names} pending={pending} text={replies[root.id] ?? ''}
          write={text => reply(old => ({ ...old, [root.id]: text }))} send={() => void answer(root)} cancel={() => activate(undefined)} />}
      </article>
    })}
  </aside>
}
