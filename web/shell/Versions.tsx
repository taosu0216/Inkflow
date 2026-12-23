import { Rows } from './Wait'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Rewind from 'kubai-icons-react/line/icons/history'
import Eye from 'kubai-icons-react/line/icons/eye'
import Close from 'kubai-icons-react/line/icons/x'
import type { HistoryEntry } from '../../src/room/types'
import type { Project } from '../../src/domain'
import { client, messageFor, type StudioProps } from '../session'
import { Surface } from './Surface'
import { SavePrompt } from './Publication'
import {groupHistory} from './history'
import { when } from './discussion'
import Changes from './Changes'

/** `since` opens at once on what changed after that version. */
export default function Versions({ session, close, since }: { session: StudioProps; close: () => void; since?: { from: number; by: string } }) {
  const { room, revision, dirty, busy, pending, conflict, reviewTick, restore } = session
  const [versions, setVersions] = useState<HistoryEntry[]>()
  const [preview, view] = useState<{ project: Project; version: number }>()
  const [changed, compare] = useState<{ from: number; to: number; by: string } | undefined>(() => since && { ...since, to: session.revision })
  const [error, report] = useState('')
  const [loading, wait] = useState(false)
  const [confirm, select] = useState<number>()
  const [naming,editName]=useState<HistoryEntry>()
  const [expanded,expand]=useState<Set<number>>(()=>new Set())
  const [counter, refresh] = useState(0)
  useEffect(() => {
    if (!room) return
    let current = true
    client.history(room)
      .then(entries => {
        if (!current) return
        report('')
        setVersions(entries.sort((a, b) => b.revision - a.revision))
      })
      .catch(error => { if (current) report(messageFor(error)) })
    return () => { current = false }
  }, [room, counter, revision, reviewTick])
  if (!room) return <SavePrompt session={session}>保存作品后，可以查看历史版本、恢复草稿。</SavePrompt>

  async function load(version: number) {
    if (!room || loading) return
    wait(true)
    report('')
    try {
      const project = await client.version(room, version)
      view({ project, version })
    } catch (error) {
      report(messageFor(error))
    } finally {
      wait(false)
    }
  }

  async function nameVersion(item:HistoryEntry,value:string) {
    if(!room||loading)return
    wait(true)
    try {
      await client.renameVersion(room,item.revision,value.trim(),item.label??'')
      editName(undefined)
      refresh(n=>n+1)
    } catch(error) {
      report(messageFor(error))
    } finally {wait(false)}
  }
  /** `first` is the oldest save told of here. What came before it is what to compare with. */
  function entry(item:HistoryEntry,first=item) {
    const prior=item.kind==='document'?versions?.find(other=>other.revision<first.revision&&other.kind==='document'):undefined
    return <div className="if-version" key={item.revision}>
      <div className="if-inline">
        <strong>版本 {item.revision}</strong>
        {item.revision === revision && <small>当前草稿</small>}
        {item.published && <small>已发布</small>}
      </div>
      {item.label&&<strong className="if-label">{item.label}</strong>}
      {/* A title is news only when it differs from the one on screen. */}
      {(item.title !== session.draft.title || item.restoredFrom != null) && <p>{[item.title !== session.draft.title && item.title,
        item.restoredFrom != null && '恢复自版本 ' + item.restoredFrom].filter(Boolean).join(' · ')}</p>}
      <small>{item.actor} · <time dateTime={String(item.createdAt)}>{when(String(item.createdAt))}</time></small>
      {naming?.revision===item.revision?<form className="if-stack" onSubmit={event=>{
        event.preventDefault()
        void nameVersion(naming,String(new FormData(event.currentTarget).get('label')??''))
      }}>
        <input autoFocus className="if-input" name="label" aria-label="版本名称" placeholder="例如，展前定稿" maxLength={60}
          onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();editName(undefined)}}}
          defaultValue={naming.label} required={!naming.label}/>
        {naming.label&&<small>清空名称可以移除标记。</small>}
        <div className="if-actions">
          <button className="if-secondary" type="button" onClick={()=>editName(undefined)}>取消</button>
          <button className="if-primary" disabled={loading}>保存名称</button>
        </div>
      </form>:confirm === item.revision ? <div className="if-stack if-note">
        <p>把版本 {item.revision} 存成新草稿？已发布的页面保持原样。</p>
        <div className="if-actions">
          <button className="if-secondary" onClick={() => select(undefined)}>取消</button>
          <button className="if-primary" disabled={busy || dirty || pending || conflict}
            onClick={async () => { if (await restore(item.revision)) close() }}>确认恢复</button>
        </div>
      </div> : <div className="if-inline">
        <button className="if-quiet" disabled={loading} onClick={() => void load(item.revision)}><Eye trigger="auto" size={16} />预览</button>
        {prior && <button className="if-quiet" onClick={() => compare({ from: prior.revision, to: item.revision, by: item.actor })}>看改动</button>}
        <button className="if-quiet" disabled={loading} onClick={()=>{select(undefined);editName(item)}}>{item.label?'修改名称':'命名版本'}</button>
        {item.revision !== revision && <button className="if-quiet" disabled={busy || dirty || pending || conflict} onClick={() => {editName(undefined);select(item.revision)}}>
          <Rewind trigger="auto" size={16} />恢复此版本
        </button>}
      </div>}
    </div>
  }
  return <div className="if-stack">
    {error && <p role="alert">{error}<button className="if-quiet" onClick={() => refresh(n => n + 1)}>重试</button></p>}
    {!error && !versions && <Rows label="正在读取版本" shape="lines" count={6} />}
    {(dirty || pending) && <p>有更改尚未保存。保存完成后可以恢复其他版本。</p>}
    {versions&&groupHistory(versions).map(([item,...earlier])=>{
      const key=earlier.at(-1)?.revision??item.revision
      const open=expanded.has(key)
      return <div className="if-stack if-period" key={key}>
        {entry(item,open?item:earlier.at(-1)??item)}
        {earlier.length>0&&<button className="if-quiet" aria-expanded={open} onClick={()=>{
          const next=new Set(expanded)
          if(open)next.delete(key)
          else next.add(key)
          expand(next)
        }}>{open?'收起':'展开'}这段编辑的 {earlier.length} 次保存</button>}
        {open&&earlier.map(other=>entry(other))}
      </div>
    })}
    {changed && <Changes session={session} {...changed} close={() => { compare(undefined); if (since) close() }} />}
    {preview && createPortal(<div className="if-ui if-history" role="dialog" aria-label="历史版本预览">
      <header className="if-head">
        <h2>版本 {preview.version} · {preview.project.title}</h2>
        <button className="if-secondary" onClick={() => view(undefined)}><Close trigger="auto" size={17} />退出预览</button>
      </header>
      <div className="if-history-body"><Surface project={preview.project} room={room} readOnly localPreview /></div>
    </div>, document.body)}
  </div>
}
