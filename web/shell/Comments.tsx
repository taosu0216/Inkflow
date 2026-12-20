import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Pin from 'kubai-icons-react/line/icons/map-pin'
import Check from 'kubai-icons-react/line/icons/circle-check'
import Reply from 'kubai-icons-react/line/icons/reply'
import Send from 'kubai-icons-react/line/icons/send'
import Close from 'kubai-icons-react/line/icons/x'
import Mention from 'kubai-icons-react/line/icons/at-sign'
import type { RoomComment } from '../../src/room/types'
import { client, messageFor, type StudioProps } from '../session'
import { anchorPoint } from './geometry'
import { captureAnchor, observeAnchors, parseAnchor, resolveAnchor, type Marker } from './anchors'
import './anchors.css'
import { SavePrompt } from './Publication'

type Props = {
  session: StudioProps
  picking: boolean
  pick: (active: boolean) => void
  selection?: { anchor: string; quote: string }
}

export default function Comments({ session, picking, pick, selection }: Props) {
  const { room, commentsTick, reviewTick, author } = session
  const [comments, show] = useState<RoomComment[]>()
  const [error, report] = useState('')
  const [text, write] = useState('')
  const [resolved, filter] = useState(false)
  const [parent, reply] = useState<RoomComment>()
  const [anchor, locate] = useState('')
  const [pending, wait] = useState(false)
  const [counter, refresh] = useState(0)
  const [mentioning, suggest] = useState(false)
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
  const highlight = target && marker?.range

  useLayoutEffect(() => {
    if (!highlight || !CSS.highlights || typeof Highlight === 'undefined') return
    CSS.highlights.set('ink-discussion', new Highlight(highlight))
    return () => { CSS.highlights.delete('ink-discussion') }
  }, [highlight])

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
        if (item.anchor) next.set(item.id, resolveAnchor(node, item.anchor))
      }
      mark(next)
    })
  }, [room, roots])

  function openThread(id: string) {
    select(id)
    setLocating(false)
    requestAnimationFrame(() => {
      const thread = threadRefs.current.get(id)
      thread?.scrollIntoView({ block: 'nearest' })
      thread?.querySelector('button')?.focus({ preventScroll: true })
    })
  }

  function threadAnchor({ anchor, id }: RoomComment, index: number) {
    if (!anchor) return
    const ref = parseAnchor(anchor)
    if (!ref && !anchorPoint(anchor)) return <blockquote>{anchor}</blockquote>
    const excerpt = ref?.kind === 'text' && ref.quote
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
        }}><Pin trigger="auto" size={15} />{excerpt ? '查看原文' : '位置 ' + (index + 1)}</button>}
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

  useEffect(() => {
    if (!room) return
    let current = true
    client.comments(room)
      .then(items => { if (current) { show(items); report('') } })
      .catch(error => { if (current) report(messageFor(error)) })
    return () => { current = false }
  }, [room, commentsTick, reviewTick, counter])

  if (!room) return <SavePrompt session={session}>保存作品后，可以标记画面位置、留言和回复。</SavePrompt>

  async function submit(item?: RoomComment) {
    if (!room || pending || (!item && !text.trim())) return
    wait(true)
    report('')
    try {
      if (item) {
        await client.resolve(room, item.id, !item.resolved)
        if (parent?.id === item.id) reply(undefined)
      } else {
        await client.comment(room, text.trim(), {
          author, parentId: parent?.id, anchor: anchor || undefined,
        })
        reply(undefined)
        write('')
        locate('')
        filter(false)
        suggest(false)
      }
      refresh(n => n + 1)
    } catch (error) {
      report(messageFor(error))
    } finally {
      wait(false)
    }
  }
  const names = Array.from(new Set([...session.names, ...(comments ?? []).map(item => item.author)]))
    .filter(name => name !== author && /^[\p{L}\d_-]+$/u.test(name))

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
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) void submit()
        }} />
      <div className="if-inline">
        <button className="if-icon" aria-label="提及成员" title="提及成员" onClick={() => {
          if (names.length) suggest(!mentioning)
          else { write(value => (value + '@').slice(0, 2000)); entry.current?.focus() }
        }}><Mention trigger="auto" size={17} /></button>
        {!parent && <button className="if-quiet" onClick={() => pick(true)}>
          <Pin trigger="auto" size={16} />{anchor ? '重选位置' : '标记位置'}
        </button>}
        <button className="if-primary" disabled={!text.trim() || pending} onClick={() => void submit()}>
          <Send trigger="auto" size={15} />发送
        </button>
      </div>
      {mentioning && <div className="if-inline">
        {names.map(name => <button className="if-quiet" key={name} onClick={() => {
          write(value => (value + '@' + name + ' ').slice(0, 2000))
          suggest(false)
          entry.current?.focus()
        }}>@{name}</button>)}
      </div>}
    </div>}
    <div className="if-tabs">
      <button aria-pressed={!resolved} onClick={() => filter(false)}>讨论中</button>
      <button aria-pressed={resolved} onClick={() => filter(true)}>已解决</button>
    </div>
    {error && <p role="alert">{error}<button className="if-quiet" onClick={() => refresh(n => n + 1)}>重试</button></p>}
    {!error && !roots.length && <p role="status">{!comments ? '正在读取评论…' : resolved ? '还没有已解决的讨论。' : '还没有留言。'}</p>}
    {roots.map((root, i) => <article key={root.id} className={'if-thread' + (root.id === active ? ' is-active' : '')}
      ref={node => { if (node) threadRefs.current.set(root.id, node); else threadRefs.current.delete(root.id) }}>
      {threadAnchor(root, i)}
      {[root, ...(comments || []).filter(item => item.parentId === root.id)].map(item =>
        <div key={item.id} className={item.parentId ? 'if-reply' : undefined}>
          <div className="if-inline"><strong>{item.author}</strong>
            <small>{new Date(item.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · 版本 {item.revision}</small>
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
      {roots.map((root, i) => {
        if (picking || (target && root.id !== active)) return
        const point = points.get(root.id)
        return point && <button key={root.id} className={'if-pin' + (root.id === active ? ' is-active' : '')}
          aria-label={'查看位置 ' + (i + 1)} style={{ left: point.x, top: point.y }}
          onClick={() => openThread(root.id)}>{i + 1}</button>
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
        locate(captureAnchor(surface(), { x: e.clientX, y: e.clientY }))
        pick(false)
        requestAnimationFrame(() => entry.current?.focus())
      }}>
        <div className="if-inline" onClick={e => e.stopPropagation()}>
          点选当前画面的位置
          <button className="if-secondary" onClick={() => pick(false)}>取消</button>
        </div>
      </div>}
    </div>, document.body)}
  </div>
}
