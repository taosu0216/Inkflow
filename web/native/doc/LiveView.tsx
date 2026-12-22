import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { CircleAlert, RefreshCw, Settings2 } from 'lucide-react'
import { signature } from '../../../src/live'
import type { Live } from '../../../src/review'
import { workspaceApi as api } from '../../workspace-api'
import { action } from './action'
import { DocumentContext } from './blocks'
import { TextCell } from './data/cells'
import { editBlock } from './data/merge'
import { forgetConnections, loadCatalog, type Catalog } from './live/connections'
import { LiveDialog } from './live/LiveDialog'
import { Settings } from './live/Setup'
import { passing, readLive, type Answer } from './live/read'
import { ShownView } from './live/Shown'
import './live/live.css'

export { LiveDialog }
export { listConnections, useConnections } from './live/connections'

type State = { data?: Answer; problem?: Answer; busy: boolean }
// Editing around a block remounts it. Keep what was on screen instead of asking the service again.
const seen = new Map<string, { at: number; data: Answer }>()
const waits = [600, 1200, 2500, 5000, 8000]

function useAnswer(live: Live) {
  const { room, publishedId, editing } = useContext(DocumentContext)
  const target = publishedId ? { id: publishedId } : room
  const of = signature(live)
  const key = [publishedId ? 'p' : 'room', target?.id, live.id, of].join('/')
  const [state, show] = useState<State>(() => ({ data: seen.get(key)?.data, busy: false }))
  const turn = useRef(0), tried = useRef(0), retry = useRef<number>(undefined)
  const [stamp, restamp] = useState(0)

  const load = useCallback((fresh = false, attempt = 0) => {
    if (!target) return
    const mine = ++turn.current
    clearTimeout(retry.current)
    tried.current = Date.now()
    show(now => ({ ...now, busy: true }))
    void readLive(target, !!publishedId, live.id, fresh).then(answer => {
      if (mine !== turn.current) return
      // A new or changed block reaches the server a moment after it appears here.
      const behind = answer.error === 'not_found' || !!answer.of && answer.of !== of
      if (behind && editing && attempt < waits.length) { retry.current = window.setTimeout(() => load(fresh, attempt + 1), waits[attempt]); return }
      if (answer.shown) {
        if (answer.of === of) seen.set(key, { at: Date.now(), data: answer })
        show({ data: answer, busy: false })
      } else {
        if (!passing(answer.error)) seen.delete(key)
        show(now => ({ data: passing(answer.error) ? now.data : undefined, problem: answer, busy: false }))
      }
    })
  }, [key, editing])

  useEffect(() => {
    const known = seen.get(key)
    if (known && Date.now() - known.at < 10_000) { tried.current = known.at; show({ data: known.data, busy: false }) } else load(stamp > 0)
    return () => { turn.current++; clearTimeout(retry.current) }
  }, [key, stamp])
  /** After the settings dialog: the block may be unchanged while its audience or connector changed. */
  const renew = useCallback(() => { seen.clear(); restamp(count => count + 1) }, [])

  useEffect(() => {
    if (!live.every) return
    const due = () => { if (document.visibilityState === 'visible' && Date.now() - tried.current >= live.every! * 1000) load() }
    const timer = setInterval(due, 5000)
    document.addEventListener('visibilitychange', due)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', due) }
  }, [live.every, load])

  return { ...state, load, renew, room, editing: editing && !publishedId, saved: !!target }
}

function clock(at: number) {
  const time = new Date(at), today = new Date().toDateString() === time.toDateString()
  return time.toLocaleString('zh-CN', { ...!today && { month: 'numeric', day: 'numeric' }, hour: '2-digit', minute: '2-digit', hour12: false })
}

const reveal = (node: HTMLElement | null) => node?.scrollIntoView({ block: 'nearest' })
const offers = { team: '授权给空间成员', personal: '授权自己使用', public: '向所有读者开放' }
const fixable = ['gone', 'writes_data', 'input_mismatch', 'shape']

export function LiveView({ live }: { live: Live }) {
  const { data, problem, busy, load, renew, room, editing, saved } = useAnswer(live)
  const [settings, open] = useState(false)
  const [replacing, replace] = useState(false)
  const [catalog, know] = useState<Catalog>()
  const [confirm, ask] = useState(false)
  const [refused, refuse] = useState('')
  const root = useRef<HTMLDivElement>(null)

  function grant(audience: 'personal' | 'team' | 'public') {
    if (audience === 'public' && !confirm) { ask(true); return }
    ask(false)
    refuse('')
    api('rooms/' + room!.id + '/links', 'POST', { connection: live.connection, audience }, room)
      .then(() => { forgetConnections(); load(true) }, error => refuse(error.message))
  }

  /** The block is found by its id, because other people may have moved it since it was drawn. */
  function save(change: (live: Live) => Live, typing?: boolean) {
    const editor = (root.current?.closest('.tiptap') as (HTMLElement & { editor?: Editor }) | null)?.editor
    if (!editor) return
    let place: number | undefined
    editor.state.doc.descendants((node, position) => {
      if (node.type.name === 'live' && JSON.parse(node.attrs.data).id === live.id) place = position
      return place === undefined
    })
    if (place === undefined) return
    const apply = () => editBlock<Live>(editor, place!, change)
    if (typing) apply(); else action(editor, apply)
  }
  const reload = useCallback(async () => { if (room) know(await loadCatalog(room, true)); renew() }, [room?.id, room?.key, renew])
  useEffect(() => { if (settings && room) void loadCatalog(room, true).then(know, error => refuse(error.message)) }, [settings, room?.id])
  const operation = catalog?.operations.find(item => item.id === live.connection)

  const { source, label } = data ?? problem ?? {}
  const title = live.title ?? label ?? source ?? '连接器数据'
  const meta = [source && '来自连接器 ' + (label && label !== title ? '「' + label + '」' : source), data?.at ? clock(data.at) + ' 更新' : ''].filter(Boolean).join(' · ')
  return <div ref={root} className="ink-live-block" aria-busy={busy}>
    <header>
      {editing ? <span className="ink-title ink-data"><TextCell value={live.title ?? ''} label="标题" placeholder={label ?? source ?? '连接器数据'} max={120}
        commit={name => save(({ title: _, ...rest }) => name.trim() ? { ...rest, title: name } : rest, true)} /></span> : <h4>{title}</h4>}
      <small>{meta}</small>
      {saved && <span className="ink-live-actions">
        <button type="button" aria-label="刷新数据" title="刷新" disabled={busy} onClick={() => load(true)}><RefreshCw size={14} data-spin={busy || undefined} /></button>
        {editing && <button type="button" aria-label="连接器设置" title="设置" aria-expanded={settings} onClick={() => open(!settings)}><Settings2 size={14} /></button>}
      </span>}
    </header>
    {!saved && <p className="ink-live-empty">保存作品后显示数据。</p>}
    {saved && !data && !problem && <div className="ink-live-loading" role="status"><span>正在取数据…</span><i /><i /><i /></div>}
    {problem && <div className="ink-live-problem" role="status" data-kept={data ? true : undefined}>
      <CircleAlert size={16} />
      <p>{problem.message}{data?.at && ' 下面是 ' + clock(data.at) + ' 的数据。'}</p>
      <span>
        {passing(problem.error) && <button type="button" disabled={busy} onClick={() => load(true)}>重试</button>}
        {editing && problem.fix?.map(audience => <button key={audience} type="button" onClick={() => grant(audience)}>
          {audience === 'public' && confirm ? '确认向所有读者开放' : offers[audience]}</button>)}
        {editing && !settings && fixable.includes(problem.error ?? '') && <button type="button" onClick={() => open(true)}>打开设置</button>}
      </span>
      {confirm && <p role="alert">确认后，打开公开链接的任何人不用登录就能看到这份数据。</p>}
      {refused && <p role="alert">{refused}</p>}
    </div>}
    {data?.shown && <ShownView shown={data.shown} id={live.id} />}
    {data?.shown && editing && data.audience === 'personal' && <p className="ink-live-note">只有你能看到这份数据。</p>}
    {/* Under the data, which stays put and shows each choice as it is made. */}
    {settings && editing && room && catalog && <div ref={reveal}>{operation
      ? <Settings key={operation.id} room={room} catalog={catalog} operation={operation} block={live} reload={reload}
        change={patch => save(now => ({ ...now, ...patch }))} replace={() => replace(true)} />
      : <div className="ink-live-settings"><p role="alert">原来选的连接器现在看不到了。</p><button type="button" className="ink-live-back" onClick={() => replace(true)}>换一个操作</button></div>}</div>}
    {replacing && createPortal(<LiveDialog room={room} initial={live} close={() => replace(false)} apply={next => { save(() => ({ ...JSON.parse(next), type: undefined }) as unknown as Live); renew() }} />,
      root.current!.closest('.ink-native') ?? document.body)}
  </div>
}
