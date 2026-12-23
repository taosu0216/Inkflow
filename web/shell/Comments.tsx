import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Pin from 'kubai-icons-react/line/icons/map-pin'
import Check from 'kubai-icons-react/line/icons/circle-check'
import Reply from 'kubai-icons-react/line/icons/reply'
import Send from 'kubai-icons-react/line/icons/send'
import Close from 'kubai-icons-react/line/icons/x'
import Mention from 'kubai-icons-react/line/icons/at-sign'
import type { RoomComment } from '../../src/room/types'
import type { StudioProps } from '../session'
import { naming, useDiscussion, when } from './discussion'
import { anchorPoint } from './geometry'
import { captureAnchor, locateAnchor, markedAt, observeAnchors, parseAnchor, resolveAnchor, shadeAnchors, type Marker } from './anchors'
import './anchors.css'
import { SavePrompt } from './Publication'

type Props = {
  session: StudioProps
  picking: boolean
  pick: (active: boolean) => void
  selection?: { anchor: string; quote: string }
  /** A thread to open, chosen on the board. */
  focus?: { id: string }
}

export default function Comments({ session, picking, pick, selection, focus }: Props) {
  const { room } = session
  const { comments, error, pending, names, post, resolve, retry } = useDiscussion(session)
  const [text, write] = useState('')
  const [resolved, filter] = useState(false)
  const [parent, reply] = useState<RoomComment>()
  const [anchor, locate] = useState('')
  const [mentioning, suggest] = useState(false)
  const typing = naming(text, names)
  const entry = useRef<HTMLTextAreaElement>(null)
  const threadRefs = useRef(new Map<string, HTMLElement>())
  const [active, select] = useState('')
  const stack = useRef<HTMLDivElement>(null)
  const surface = () => stack.current?.closest('.if-stage')?.querySelector('.if-surface') ?? null
  const roots = useMemo(() => comments?.filter(item => !item.parentId && item.resolved === resolved).reverse() ?? [], [comments, resolved])
  const [points, mark] = useState(new Map<string, Marker | null | undefined>())
  const [locating, setLocating] = useState(false)
  const target = locating && roots.find(item => item.id === active)
  const marker = points.get(active)
  const { top, bottom } = marker?.insets ?? { top: 18, bottom: 18 }
  const quote = selection?.anchor === anchor ? selection.quote : undefined
  // Marked words are shaded where they stand and a board keeps its own marks. Other places get a number that stays with its thread.
  const numbers = useMemo(() => new Map((comments ?? []).filter(item => {
    const ref = parseAnchor(item.anchor)
    return !item.parentId && item.anchor && (anchorPoint(item.anchor) || (ref && ref.kind !== 'text' && ref.kind !== 'board'))
  }).map((item, i) => [item.id, i + 1])), [comments])

  useLayoutEffect(() => {
    if (!CSS.highlights || typeof Highlight === 'undefined') return
    const ranges: Range[] = []
    points.forEach((marker, id) => { if (marker?.range && id !== active) ranges.push(marker.range) })
    const current = points.get(active)?.range
    CSS.highlights.set('ink-threads', new Highlight(...ranges))
    if (current) CSS.highlights.set('ink-discussion', new Highlight(current))
    return () => { CSS.highlights.delete('ink-threads'); CSS.highlights.delete('ink-discussion') }
  }, [points, active])

  useEffect(() => {
    const node = surface()
    if (!node || picking) return
    const click = (event: Event) => {
      const id = markedAt(points, (event as MouseEvent).clientX, (event as MouseEvent).clientY)
      if (id) openThread(id)
    }
    node.addEventListener('click', click)
    return () => node.removeEventListener('click', click)
  }, [points, picking])

  useEffect(() => {
    if (!selection) return
    reply(undefined)
    locate(selection.anchor)
    filter(false)
    setLocating(false)
    suggest(false)
    entry.current?.focus()
    entry.current?.scrollIntoView({ block: 'nearest' })
  }, [selection])

  useLayoutEffect(() => {
    const node = surface()
    if (!room || !node || !roots.some(item => item.anchor)) return
    return observeAnchors(node, () => {
      const next = new Map<string, Marker | null | undefined>()
      for (const item of roots) {
        if (!item.anchor) continue
        const words = locateAnchor(node, item.anchor)
        next.set(item.id, words?.range ? words : resolveAnchor(node, item.anchor))
      }
      mark(next)
    })
  }, [room, roots])

  // A web page shades the words being discussed itself, and those about to be.
  const current = roots.find(item => item.id === active)?.anchor
  useEffect(() => {
    const node = surface()
    if (!node) return
    shadeAnchors(node, [...roots.map(item => item.anchor), quote && anchor], quote ? anchor : current)
    return () => shadeAnchors(node, [])
  }, [roots, current, quote, anchor])

  const opened = useRef<object>(undefined)
  useEffect(() => {
    if (!focus || !comments || opened.current === focus) return
    opened.current = focus
    filter(false)
    openThread(focus.id)
  }, [focus, comments])

  /** A number stands up and to the right of its place, and turns the other way at an edge. */
  function beside({ x, y, above = y, below = y }: Marker) {
    const box = surface()?.getBoundingClientRect(), size = 30, gap = 4
    const left = box && x + gap + size > box.right ? x - gap - size : x + gap
    const top = box && above - gap - size < box.top ? below + gap : above - gap - size
    return { left, top, transform: 'none' }
  }

  function openThread(id: string) {
    select(id)
    setLocating(false)
    requestAnimationFrame(() => {
      const thread = threadRefs.current.get(id)
      thread?.scrollIntoView({ block: 'nearest' })
      thread?.querySelector('button')?.focus({ preventScroll: true })
    })
  }

  function threadAnchor({ anchor, id }: RoomComment) {
    if (!anchor) return
    const ref = parseAnchor(anchor)
    if (!ref && !anchorPoint(anchor)) return <blockquote>{anchor}</blockquote>
    const excerpt = ref?.kind === 'text' ? ref.quote : ref?.kind === 'element' ? ref.quote ?? ref.text : undefined
    return <>
      {excerpt && <blockquote>{excerpt}</blockquote>}
      {points.get(id) === null ? <small>原内容已删除或替换</small>
        : <button className="if-quiet" onClick={() => {
          const node = surface()
          const point = node && resolveAnchor(node, anchor, true)
          if (point) {
            mark(current => new Map(current).set(id, point))
            select(id)
            setLocating(true)
          }
        }}><Pin trigger="auto" size={15} />{numbers.has(id) ? '位置 ' + numbers.get(id) : excerpt ? '查看原文' : '查看位置'}</button>}
    </>
  }

  useEffect(() => {
    if (!target) return
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      openThread(active)
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [target, active])

  if (!room) return <SavePrompt session={session}>保存作品后，可以标记画面位置、留言和回复。</SavePrompt>

  function name(person: string) {
    write(value => (typing ? value.slice(0, value.length - typing.typed.length) + person + ' ' : value + '@' + person + ' ').slice(0, 2000))
    suggest(false)
    entry.current?.focus()
  }

  async function submit(item?: RoomComment) {
    if (!room || pending || (!item && !text.trim())) return
    if (item) {
      if (await resolve(item) && parent?.id === item.id) reply(undefined)
    } else if (await post(text.trim(), { parentId: parent?.id, anchor })) {
      reply(undefined)
      write('')
      locate('')
      filter(false)
      suggest(false)
    }
  }

  return <div ref={stack} className="if-stack" data-locating={target ? 'true' : undefined}>
    {session.access !== 'read' && <div className="if-composer">
      {parent && <div className="if-inline">
        <small>回复 {parent.author}</small>
        <button className="if-icon" aria-label="取消回复" onClick={() => reply(undefined)}><Close trigger="auto" size={15} /></button>
      </div>}
      {anchor && <div className={quote ? 'if-quote' : 'if-inline'}>
        {quote ? <blockquote>{quote}</blockquote> : <small>已标记画面位置</small>}
        <button className="if-icon" aria-label={quote ? '移除引用' : '移除位置'} onClick={() => locate('')}><Close trigger="auto" size={15} /></button>
      </div>}
      <textarea ref={entry} aria-label="评论内容" placeholder="写下想法，用 @ 提及成员" value={text} maxLength={2000}
        disabled={pending} onChange={e => write(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          // The same keys as the notes beside a document.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            void submit()
          } else if (e.key === 'Tab' && !e.shiftKey && typing?.people.length) {
            e.preventDefault()
            name(typing.people[0])
          } else if (e.key === 'Escape' && text.trim()) {
            // The first Escape only leaves the box. Closing the panel would lose the words.
            e.preventDefault()
            e.currentTarget.blur()
          }
        }} />
      <div className="if-inline">
        <button className="if-icon" aria-label="提及成员" title="提及成员" onClick={() => {
          if (names.length) suggest(!mentioning)
          else { write(value => (value + '@').slice(0, 2000)); entry.current?.focus() }
        }}><Mention trigger="auto" size={17} /></button>
        {!parent && <button className="if-quiet" onClick={() => pick(true)}>
          <Pin trigger="auto" size={16} />{anchor ? '重选位置' : '标记位置'}
        </button>}
        <button className="if-primary" title="发送 · Enter" disabled={!text.trim() || pending} onClick={() => void submit()}>
          <Send trigger="auto" size={15} />发送
        </button>
      </div>
      {(mentioning || !!typing?.people.length) && <div className="if-inline">
        {(typing?.people ?? names).map(person => <button className="if-quiet" key={person} onClick={() => name(person)}>@{person}</button>)}
      </div>}
    </div>}
    {!!comments?.length && <div className="if-tabs">
      <button aria-pressed={!resolved} onClick={() => filter(false)}>讨论中</button>
      <button aria-pressed={resolved} onClick={() => filter(true)}>已解决</button>
    </div>}
    {error && <p role="alert">{error}<button className="if-quiet" onClick={retry}>重试</button></p>}
    {!error && !comments && <p role="status">正在读取评论…</p>}
    {!!comments?.length && !roots.length && <p role="status">{resolved ? '还没有已解决的讨论。' : '都解决了。'}</p>}
    {roots.map(root => <article key={root.id} className={'if-thread' + (root.id === active ? ' is-active' : '')}
      ref={node => { if (node) threadRefs.current.set(root.id, node); else threadRefs.current.delete(root.id) }}>
      {threadAnchor(root)}
      {[root, ...(comments || []).filter(item => item.parentId === root.id)].map(item =>
        <div key={item.id} className={item.parentId ? 'if-reply' : undefined}>
          <div className="if-inline"><strong>{item.author}</strong>{item.agent && <small className="if-agent">AI 助手</small>}
            <small><time dateTime={item.createdAt}>{when(item.createdAt)}</time></small>
          </div>
          <p>{item.text}</p>
        </div>)}
      {session.access !== 'read' && <div className="if-inline">
        {!resolved && <button className="if-quiet" onClick={() => {
          reply(root)
          locate('')
          entry.current?.focus()
          entry.current?.scrollIntoView({ block: 'nearest' })
        }}><Reply trigger="auto" size={15} />回复</button>}
        <button className="if-quiet" disabled={pending} onClick={() => void submit(root)}>
          <Check trigger="auto" size={15} />{resolved ? '重新打开' : '标记已解决'}
        </button>
      </div>}
    </article>)}

    {createPortal(<div className="if-ui if-annotations">
      {roots.map(root => {
        const point = points.get(root.id), number = numbers.get(root.id)
        // A board place has no number. While it is being looked at, a ring shows the exact spot.
        const ringed = target && target.id === root.id && !point?.range
        if (picking || (target && root.id !== active) || !(number || ringed)) return
        // Words in a web page are shaded where they stand, so a ring over them would only cover them.
        const ref = parseAnchor(root.anchor)
        if (target && ref?.kind === 'element' && ref.quote) return
        return point && <button key={root.id} className={'if-pin' + (root.id === active ? ' is-active' : '')}
          aria-label={number ? '查看位置 ' + number : '返回评论'} style={target ? { left: point.x, top: point.y } : beside(point)}
          onClick={() => openThread(root.id)}>{number}</button>
      })}
      {target && <button className="if-anchor-back" aria-label="返回评论" autoFocus
        style={(marker?.y ?? 0) > innerHeight - bottom - 78 ? { top, bottom: 'auto' } : { bottom }}
        onClick={() => openThread(active)}>
        <Reply trigger="auto" size={16} /> 返回评论
        <span>{marker === null ? '原内容已删除或替换' : target.text}</span>
      </button>}
      {picking && <div className="if-pick" onClick={e => {
        // Let the native renderer hit-test the content underneath this click layer.
        e.currentTarget.style.pointerEvents = 'none'
        void captureAnchor(surface(), { x: e.clientX, y: e.clientY }).then(place => {
          locate(place)
          pick(false)
          requestAnimationFrame(() => entry.current?.focus())
        })
      }}>
        <div className="if-inline" onClick={e => e.stopPropagation()}>
          点选当前画面的位置
          <button className="if-secondary" onClick={() => pick(false)}>取消</button>
        </div>
      </div>}
    </div>, document.body)}
  </div>
}
