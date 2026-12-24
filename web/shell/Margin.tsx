import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { RoomComment } from '../../src/room/types'
import type { StudioProps } from '../session'
import { locateAnchor, markedAt, observeAnchors, subjectOf, type Marker } from './anchors'
import { Around } from './Picker'
import { stack } from './geometry'
import { useDiscussion } from './discussion'
import { Entry, Messages } from './Talk'

type Selection = { anchor: string; quote: string; label?: string }
const draftId = 'draft'
export default function Margin({ session, selection, clear }: { session: StudioProps; selection?: Selection; clear: () => void }) {
  const { comments, error, names, post, resolve, retry, unsent } = useDiscussion(session)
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
      const hit = markedAt(places, clientX, clientY)
      activate(hit)
      // An empty box has nothing to lose. Written words stay until someone closes or sends them.
      if (selection && hit !== draftId && !draft.trim()) clear()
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

  function send() {
    if (!draft.trim()) return
    post(draft.trim(), { anchor })
    write('')
    activate(undefined)
    clear()
  }
  function answer(root: RoomComment) {
    const text = replies[root.id]?.trim()
    if (!text) return
    post(text, { parentId: root.id })
    reply(old => ({ ...old, [root.id]: '' }))
  }

  const around = places.get(selection ? draftId : active ?? '')?.box
  return <><aside className="if-ui if-margin" ref={column} aria-label="正文旁的评论">
    {error && <p role="alert">{error}<button className="if-quiet" onClick={retry}>重试</button></p>}
    {selection && <section key={draftId} {...card(draftId)} aria-label="新评论">
      <header>{selection.quote ? <blockquote>{selection.quote}</blockquote> : <small>{selection.label ?? '交互块'}</small>}
        <button type="button" className="if-icon" aria-label="关闭评论框" title="关闭" onClick={clear}><X size={15} /></button></header>
      <Entry label="评论内容" placeholder="写下想法，用 @ 提及成员" names={names} pending={false} focus={selection} text={draft} write={write}
        send={send} cancel={clear} />
    </section>}
    {threads.map(root => {
      const subject = subjectOf(root.anchor)
      const messages = [root, ...(comments ?? []).filter(item => item.parentId === root.id)]
      const last = messages[messages.length - 1]
      const shown = active === root.id || messages.length < 4 ? messages : [root, last]
      return <article key={root.id} {...card(root.id)} onClick={() => activate(root.id)} onFocus={() => activate(root.id)}>
        <header>
          {subject?.words ? <blockquote>{subject.words}</blockquote> : <small>{subject?.label ?? '整篇文档'}</small>}
          {canWrite && <button type="button" className="if-icon" aria-label="标记已解决" title="标记已解决" disabled={!!root.sending || !!root.failed}
            onClick={event => { event.stopPropagation(); resolve(root) }}><Check size={16} /></button>}
        </header>
        {root.anchor && places.get(root.id) === null && <small>原内容已删除或替换</small>}
        <Messages items={shown} unsent={unsent} left={messages.length - shown.length} />
        {canWrite && active === root.id && <Entry label="回复内容" placeholder="回复" names={names} pending={!!root.sending || !!root.failed} text={replies[root.id] ?? ''}
          write={text => reply(old => ({ ...old, [root.id]: text }))} send={() => answer(root)} cancel={() => activate(undefined)} />}
      </article>
    })}
  </aside>
    {around && <Around box={around} />}</>
}
