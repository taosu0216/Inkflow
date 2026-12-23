// Deleting is undone here: at once from the note at the bottom, or within thirty days from the window.
import { Rows } from './Wait'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { workspaceApi as api } from '../workspace-api'
import type { RoomSummary } from '../../src/platform'
import { kindIcons } from './kinds'
import { Sheet } from './Sheet'

export const changed = () => window.dispatchEvent(new Event('inkflow:space'))

export async function restore(id: string) {
  await api('trash/' + id, 'POST', {})
  settled(id)
  changed()
}

type Note = { id: string; title: string; undo: () => Promise<unknown>; failed?: string }
let note: Note | undefined
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
function say(next: Note | undefined) {
  note = next
  listeners.forEach(listener => listener())
}
export const offerUndo = (id: string, title: string, undo: Note['undo']) => say({ id, title, undo })

/** Restored or cleared away from the window, there is nothing left to undo. */
const settled = (id: string) => { if (note?.id === id) say(undefined) }

/** It stands outside the list, so that it is still there when deleting took the person somewhere else. */
export function Undo() {
  const value = useSyncExternalStore(subscribe, () => note)
  const [held, hold] = useState(false)
  // It waits while the pointer or the keyboard is on it.
  useEffect(() => {
    if (!value || held) return
    const timer = setTimeout(() => say(undefined), 8000)
    return () => clearTimeout(timer)
  }, [value, held])
  const undo = () => {
    say(undefined)
    void value!.undo().catch(error => say({ ...value!, failed: (error as Error).message }))
  }
  return <div role="status">{value && <div className="if-ui if-toast" onPointerEnter={() => hold(true)} onPointerLeave={() => hold(false)} onFocus={() => hold(true)} onBlur={() => hold(false)}>
    <span>{value.failed ?? `已删除「${value.title}」`}</span><button type="button" onClick={undo}>{value.failed ? '再试一次' : '撤销'}</button></div>}</div>
}

type Deleted = { id: string; title: string; kind: RoomSummary['kind']; project: string; deletedBy: string | null; days: number }

export function Trash({ workspace, close }: { workspace: string; close: () => void }) {
  const [works, show] = useState<Deleted[]>()
  const [sure, ask] = useState<string>()
  const [error, report] = useState('')
  const load = () => api<{ works: Deleted[] }>('trash?workspace=' + workspace).then(result => show(result.works), error => report((error as Error).message))
  useEffect(() => { void load() }, [])
  const act = (task: () => Promise<unknown>) => {
    report('')
    void task().catch(error => report((error as Error).message)).then(load).then(changed)
  }
  return <div className="if-ui"><Sheet center title="最近删除" close={close}>
    {error && <p role="alert">{error}</p>}
    {!works ? <Rows label="正在读取" /> : !works.length ? <p role="status">删除的作品会在这里保留 30 天。</p>
      : <ul className="if-trash">{works.map(work => { const Icon = kindIcons[work.kind]; const title = work.title || '未命名'; return <li key={work.id}>
        <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
        <span><strong>{title}</strong><small>{work.project} · {work.deletedBy ?? '已注销的账户'} 删除 · 还剩 {work.days} 天</small></span>
        <button type="button" className="if-secondary" aria-label={'恢复「' + title + '」'} onClick={() => act(() => restore(work.id))}>恢复</button>
        <button type="button" className="if-secondary if-danger" onBlur={() => ask(undefined)}
          onClick={() => { if (sure !== work.id) return ask(work.id); ask(undefined); act(() => api('trash/' + work.id, 'DELETE').then(() => settled(work.id))) }}>
          {sure === work.id ? '确认，无法恢复' : '彻底删除'}</button>
      </li> })}</ul>}
  </Sheet></div>
}
