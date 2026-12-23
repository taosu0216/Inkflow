import { deletedWork } from '../src/errors'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Project } from '../src/domain'
import type { LiveEvent } from '../src/room/types'
import { documentFormat } from '../src/native'
import { InkflowClient, RequestError, type Room } from '../sdk/client'
import { workspaceApi } from './workspace-api'
import { templates } from './templates'
import { createRoom, messageFor, readPreference, writePreference } from './shell/api'
import { reconcile, type Revision } from './shell/reconcile'
import { commitDrafts, safeToLeave, type Left } from './shell/leaving'
import { go, readdress } from './shell/router'
import { hear } from './talk'

export const client = new InkflowClient(location.origin)
// The server hands a newer kind of block only to a page that says it can show it.
const send = client['request'].bind(client)
client['request'] = ((path, ...rest) => send(/^\/api\/rooms\/[\w-]+(?:\/restore|\?access=1)?$/.test(path)
  ? path + (path.includes('?') ? '&' : '?') + 'format=' + documentFormat : path, ...rest)) as typeof send
export { messageFor }
export const loadPublished = (id: string) => client.loadPublished(id)
const aliases = ['松鼠', '海燕', '白鲸', '山雀', '水獭', '白鹭']
const madeUp = /^(松鼠|海燕|白鲸|山雀|水獭|白鹭|知更鸟|梅花鹿|蜂鸟|雨燕) ?\d{2}$/
const fragment = (name: string) => new URLSearchParams(location.hash.slice(1)).get(name) ?? ''

function savedKey(id: string) {
  try {
    return sessionStorage.getItem('inkflow.edit:' + id) || ''
  } catch {
    return ''
  }
}

function remember(room: Room) {
  try {
    if (room.key) sessionStorage.setItem('inkflow.edit:' + room.id, room.key)
  } catch { /* The full invitation remains usable without storage. */ }
}

type Access = { access: 'edit' | 'comment' | 'read'; canInvite: boolean }
export type Opened = { room: Room; snapshot: Awaited<ReturnType<InkflowClient['readWithAccess']>> }
const refused = (error: unknown) => error instanceof RequestError && [401, 403, 404].includes(error.status)

/** Reads a work ahead of showing it. Nothing when it cannot be read, and the session then says why. */
export async function openRoom(room: Room): Promise<Opened | undefined> {
  if (room.key && !/^[a-zA-Z0-9_-]+$/.test(room.key)) return
  try {
    const snapshot = await client.readWithAccess(room)
    remember(room)
    return { room, snapshot }
  } catch (error) {
    const key = !room.key && savedKey(room.id)
    if (key && refused(error)) return openRoom({ id: room.id, key })
  }
}

// The collaboration stream owns the native body. A form may change its
// title or its permissions, but must not restore an older body or epoch.
function nativeMetadata(project: Project) {
  const { [project.kind + '.json']: body, ...files } = project.files
  return JSON.stringify([project.title, JSON.parse(body).epoch ?? '', files])
}

async function saveMetadata(room: Room, before: Revision, base: Project, publishing: boolean) {
  const draft = before.draft
  const file = draft.kind + '.json'
  const original = nativeMetadata(base)
  for (let attempt = 0; ; attempt++) {
    const latest = await client.read(room)
    if (latest.draft.kind !== draft.kind || nativeMetadata(latest.draft) !== original ||
      (publishing && latest.revision !== before.revision)) {
      throw new RequestError(409, '作品已更改，请读取最新版本。')
    }
    const merged = { ...draft, files: { ...draft.files, [file]: latest.draft.files[file] } }
    try {
      const saved = await client.save(room, merged, latest.revision)
      return { draft: merged, revision: saved.revision }
    } catch (error) {
      // Retry one rejected conditional write only. Never retry an ambiguous
      // network outcome, nor publish changes the author has not reviewed.
      if (publishing || attempt || !(error instanceof RequestError) || error.status !== 409) throw error
    }
  }
}

type State = Revision & Access & {
  room?: Room
  busy: boolean
  connected: boolean
  peers: number
  names: string[]
  /** An agent just changed this work, in words. Shown for a few seconds. */
  visit?: string
  /** The version before that agent began, for a document whose changes can be looked through. */
  visitFrom?: number
  publishedUrl: string | null
  /** The revision readers see, and the newest one this page has heard of. */
  publishedRevision: number | null
  latest: number
  error: string
  reviewTick: number
  commentsTick: number
  feedbackTick: number
}

const visits: Record<string, string> = { save: ' 更新了作品', publish: ' 更新了公开版', restore: ' 恢复了旧版本' }

/** What a fresh read of the room changes. */
function arrived(now: State, room: Room, snapshot: Opened['snapshot'], discard?: Project) {
  const next = reconcile(now, snapshot, discard)
  return {
    ...next,
    access: snapshot.access, canInvite: snapshot.canInvite,
    publishedUrl: snapshot.published ? client.publicUrl(room.id) : null,
    publishedRevision: snapshot.publishedRevision ?? null,
    error: next === now && now.dirty ? now.error : '',
  }
}

export type StudioProps = State & {
  change: (project: Project) => void
  reload: () => void
  save: () => Promise<boolean>
  /** Writes a change worked out from the source, as one version. */
  rewrite: (make: (project: Project) => Project | undefined) => Promise<boolean>
  publish: () => Promise<boolean>
  usingCreationGrant: boolean
  create: (project: Project, projectId?: string) => Promise<void>
  restore: (revision: number) => Promise<boolean>
  unpublish: () => Promise<boolean>
  /** Shows why something outside the draft did not work. */
  fail: (message: string) => void
  author: string
  known: (account: string) => void
  setAuthor: (name: string) => void
  pending: boolean
  onPending: (pending: boolean) => void
  /** Readers do not see the draft as it stands: it has changed since publishing, or was never published. */
  unpublished: boolean
  onSnapshot: (revision: number, content: string) => void
}

/** `from` names the invitation this work was opened with, and may bring the work already read. */
export function useSession(id?: string, from?: { key: string; opened?: Opened }): StudioProps & { leave: () => Promise<Left>; clean: () => boolean } {
  const [state, render] = useState<State>(() => {
    const blank: State = {
      room: id ? { id, key: from?.key ?? fragment('edit') } : undefined,
      draft: templates[0], dirty: false, busy: false, connected: false,
      peers: 0, names: [], conflict: false, publishedUrl: null, publishedRevision: null, latest: 0, error: '', revision: 0,
      reviewTick: 0, commentsTick: 0, feedbackTick: 0, access: 'edit', canInvite: !id,
    }
    const opened = from?.opened
    return opened ? { ...blank, ...arrived(blank, opened.room, opened.snapshot), room: opened.room } : blank
  })
  const [author, identify] = useState(() => {
    const saved = readPreference('author').slice(0, 60)
    if (saved) return saved
    const alias = aliases[Math.floor(Math.random() * 6)] + (10 + Math.floor(Math.random() * 90))
    writePreference('author', alias)
    return alias
  })
  const [pending, hold] = useState(false)
  // Asked while leaving, before the next drawing.
  const unsent = useRef(false)
  const current = useRef(state)
  const editBase = useRef(state.draft)
  const deferredSync = useRef(false)
  const receiveSnapshot = useRef<StudioProps['onSnapshot'] | undefined>(undefined)
  const socket = useRef<WebSocket | null>(null)
  const name = useRef(author)
  const { room } = state
  const update = useCallback((patch: Partial<State>) => {
    current.current = { ...current.current, ...patch }
    render(current.current)
  }, [])

  const onPending = useCallback((next: boolean) => {
    unsent.current = next
    hold(next)
    // Words on their way count as newer than anything published, before their revision is known.
    if (next) update({ latest: Math.max(current.current.latest, current.current.revision + 1) })
  }, [update])

  const sync = useCallback(async (target: Room, discard?: Project) => {
    if (current.current.busy) {
      deferredSync.current = true
      return
    }
    if (target.key && !/^[a-zA-Z0-9_-]+$/.test(target.key)) {
      update({ error: '邀请链接不完整。请向作者索取完整的邀请链接。' })
      return
    }
    try {
      const snapshot = await client.readWithAccess(target)
      const now = current.current
      if (target !== now.room || snapshot.revision < now.revision) return
      if (now.busy) {
        deferredSync.current = true
        return
      }
      remember(target)
      update(arrived(now, target, snapshot, discard))
    } catch (error) {
      if (target !== current.current.room) return
      const key = !current.current.revision && !target.key && savedKey(target.id)
      if (key && refused(error)) {
        update({ room: { id: target.id, key } })
      } else update({ error: messageFor(error) })
    }
  }, [update])

  const ready = state.revision > 0
  useEffect(() => {
    if (!room) return
    if (!ready) {
      void sync(room)
      return
    }
    let stopped = false
    let retry: number
    let delay = 1000
    let incremental = 0
    let received: { revision: number; content: string } | undefined
    let refresh: number | undefined
    let farewell: number | undefined

    // The two sockets can arrive in either order. Only combine a complete
    // acknowledged editor snapshot with consecutive content-only saves.
    const applySnapshot = () => {
      const now = current.current
      if (!received || received.revision !== incremental || now.revision >= incremental ||
        now.access !== 'edit' || now.busy || now.room !== room) return false
      const { draft } = now
      const files = { ...draft.files, [draft.kind + '.json']: received.content }
      update({ draft: { ...draft, files }, revision: incremental })
      received = undefined
      clearTimeout(refresh)
      refresh = undefined
      return true
    }
    receiveSnapshot.current = (revision, content) => {
      if (revision <= current.current.revision) return
      received = { revision, content }
      applySnapshot()
    }
    // Commenters, viewers and presentation mode have no collaboration
    // socket. Batch their reads and recover a delayed editor connection.
    const scheduleRead = () => {
      if (refresh !== undefined) return
      refresh = window.setTimeout(() => {
        refresh = undefined
        if (!stopped && incremental > current.current.revision) void sync(room)
      }, current.current.access === 'edit' ? 900 : 200)
    }
    const connect = () => {
      const url = new URL('/api/rooms/' + room.id + '/live', client.origin)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(url, room.key ? ['inkflow', 'edit.' + room.key] : ['inkflow'])
      socket.current = ws
      ws.onopen = () => {
        if (stopped) return
        delay = 1000
        ws.send(JSON.stringify({ type: 'identity', name: name.current }))
        update({ connected: true, reviewTick: current.current.reviewTick + 1 })
        void sync(room)
      }
      ws.onmessage = (event) => {
        if (stopped) return
        let info: LiveEvent
        try { info = JSON.parse(event.data) } catch { return }
        const now = current.current
        const looked = now.draft.kind === 'document' && info.event === 'save'
        if (info.by && (!info.incremental || looked) && info.event in visits) {
          clearTimeout(farewell)
          farewell = window.setTimeout(() => update({ visit: undefined, visitFrom: undefined }), looked ? 12_000 : 6000)
          update({ visit: info.by + visits[info.event], visitFrom: looked ? now.visitFrom ?? Math.max(now.revision, incremental) : undefined })
        }
        const spoken = info.event === 'comment' && !(info.comment && hear(room.id, info.comment))
        update({
          peers: info.peers, names: info.names || [],
          publishedUrl: info.published ? client.publicUrl(room.id) : null,
          publishedRevision: info.publishedRevision ?? null,
          latest: Math.max(now.latest, info.revision),
          ...(spoken ? { commentsTick: now.commentsTick + 1 } : {}),
          ...(info.event === 'feedback' ? { feedbackTick: now.feedbackTick + 1 } : {}),
          ...(info.event === 'publish'||info.event === 'history' ? { reviewTick: now.reviewTick + 1 } : {}),
        })
        if (info.revision <= now.revision || info.revision === incremental) return
        if (info.incremental && (now.draft.kind === 'document' || now.draft.kind === 'board')
          && info.revision === Math.max(now.revision, incremental) + 1) {
          incremental = info.revision
          if (!applySnapshot()) scheduleRead()
        } else {
          incremental = 0
          clearTimeout(refresh)
          refresh = undefined
          void sync(room)
        }
      }
      ws.onclose = event => {
        if (stopped) return
        update({ connected: false, peers: 0, names: [] })
        // Deleted while open. Nothing more will come, and what is not saved stays on screen.
        if (event.code === 4006) {
          stopped = true
          // The editor of a document or board says it itself, along with what becomes of the words.
          const { draft, access } = current.current
          if (access !== 'edit' || draft.kind !== 'document' && draft.kind !== 'board') update({ error: deletedWork })
          window.dispatchEvent(new Event('inkflow:space'))
          return
        }
        if (event.code === 4004) {
          // Changing a workspace role closes existing streams too. Recheck access before reconnecting.
          update({ access: 'read', canInvite: false })
          void client.readWithAccess(room).then(info=>{
            if(stopped) return
            update({access:info.access,canInvite:info.canInvite,error:''})
            connect()
          }).catch(()=>{
            if(!stopped) update({error:'此邀请已失效，请向作者索取新的链接。'})
          })
          return
        }
        retry = window.setTimeout(connect, delay)
        delay = Math.min(15000, delay * 2)
      }
    }
    connect()
    return () => {
      stopped = true
      clearTimeout(refresh)
      clearTimeout(farewell)
      receiveSnapshot.current = undefined
      clearTimeout(retry)
      socket.current?.close()
      socket.current = null
    }
  }, [room, ready, sync, update])

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!current.current.dirty && !unsent.current) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])

  function finish() {
    update({ busy: false })
    const target = current.current.room
    if (deferredSync.current && target) {
      deferredSync.current = false
      void sync(target)
    }
  }

  function failed(error: unknown) {
    const conflict = error instanceof RequestError && error.status === 409
    update({ error: messageFor(error), conflict: current.current.conflict || conflict })
    return false
  }

  const persist = async (publishing: boolean) => {
    const before = current.current
    if (before.access !== 'edit' || before.busy || before.conflict || pending) return false
    update({ busy: true, error: '' })
    let target = before.room
    let revision = before.revision
    let draft = before.draft
    try {
      if (!target) {
        const created = await createRoom(client, draft, fragment('start'))
        target = { id: created.id, key: created.key }
        revision = created.revision
        remember(target)
        readdress(client.inviteUrl(target))
      } else if (before.dirty) {
        if (draft.kind === 'document' || draft.kind === 'board') {
          const saved = await saveMetadata(target, before, editBase.current, publishing)
          draft = saved.draft
          revision = saved.revision
        } else revision = (await client.save(target, draft, revision)).revision
      }
      const dirty = current.current.draft !== before.draft
      update({ room: target, revision, dirty, ...(!dirty ? { draft } : {}) })
      if (publishing) {
        const published = await client.publish(target, revision)
        update({ revision: published.revision, publishedRevision: published.revision, latest: published.revision,
          publishedUrl: client.publicUrl(target.id), reviewTick: current.current.reviewTick + 1 })
      }
      return true
    } catch (error) {
      return failed(error)
    } finally {
      finish()
    }
  }

  // Someone may have saved since the source was read. The change is then worked out again from theirs.
  async function rewrite(make: (project: Project) => Project | undefined) {
    const now = current.current
    if (now.access !== 'edit' || now.busy || now.conflict || now.dirty || pending) return false
    if (!now.room) {
      const next = make(now.draft)
      if (next) update({ draft: next, dirty: true, error: '' })
      return !!next
    }
    update({ busy: true, error: '' })
    try {
      for (let attempt = 0; ; attempt++) {
        const latest = await client.read(now.room)
        const next = make(latest.draft)
        if (!next) return false
        try {
          const { revision } = await client.save(now.room, next, latest.revision)
          update({ draft: next, revision, latest: Math.max(current.current.latest, revision), dirty: false })
          return true
        } catch (error) {
          if (attempt > 1 || !(error instanceof RequestError) || error.status !== 409) throw error
        }
      }
    } catch (error) {
      update({ error: messageFor(error) })
      return false
    } finally {
      finish()
    }
  }

  // Only the user's own room receives automatic saves. A local example is
  // anonymous until the visitor explicitly creates, saves or publishes a copy.
  useEffect(() => {
    if (!room || state.busy || !state.dirty || state.conflict || state.error || pending) return
    const timeout = setTimeout(() => void persist(false), 1100)
    return () => clearTimeout(timeout)
  }, [room, state.busy, state.draft, state.dirty, state.conflict, state.error, pending])

  async function create(project: Project, projectId?: string) {
    if (current.current.busy || current.current.dirty || pending) return
    update({ busy: true, error: '' })
    try {
      const result = await createRoom(client, project, fragment('start'), projectId)
      remember(result)
      finish()
      go(client.inviteUrl(result))
    } catch (error) {
      failed(error)
      finish()
    }
  }

  const saveNow = useRef(persist)
  saveNow.current = persist
  const clean = () => !current.current.busy && safeToLeave()

  /** Writes what is still only here, before another work takes this one's place. */
  async function leave(): Promise<Left> {
    commitDrafts()
    let quiet = 0
    for (const until = Date.now() + 8000; Date.now() < until;) {
      // A moment for work that was waiting on the last save to start.
      await new Promise(done => setTimeout(done, 30))
      const now = current.current
      // A draft that was never saved has nowhere to go.
      if (!now.room && now.dirty) return 'page'
      if (clean()) {
        if (++quiet > 1) return 'written'
        continue
      }
      quiet = 0
      if (now.busy) continue
      if (!navigator.onLine) return 'stuck'
      if (!now.dirty) continue
      if (now.conflict || now.access !== 'edit') return 'stuck'
      // Words still travelling to the room go first. The title is written after them.
      if (!unsent.current && !await saveNow.current(false) && current.current.error) return 'stuck'
    }
    return 'stuck'
  }

  async function restore(from: number) {
    const now = current.current
    if (!now.room || now.access !== 'edit' || now.busy || now.conflict || now.dirty || pending) return false
    update({ busy: true, error: '' })
    try {
      const snapshot = await client.restore(now.room, from, now.revision)
      update({
        ...reconcile(current.current, snapshot),
        publishedUrl: snapshot.published ? client.publicUrl(now.room.id) : null,
        publishedRevision: snapshot.publishedRevision ?? null,
      })
      return true
    } catch (error) {
      return failed(error)
    } finally {
      finish()
    }
  }

  async function unpublish() {
    const now = current.current
    if (!now.room || now.access !== 'edit' || now.busy || now.conflict || pending) return false
    update({ busy: true, error: '' })
    try {
      await client.unpublish(now.room, now.revision)
      update({ publishedUrl: null, publishedRevision: null, reviewTick: current.current.reviewTick + 1 })
      return true
    } catch (error) {
      return failed(error)
    } finally {
      finish()
    }
  }

  return {
    ...state, author, pending, onPending, leave, clean,
    unpublished: state.publishedRevision !== Math.max(state.revision, state.latest) || state.dirty || pending, create, restore, unpublish, fail: (message: string) => update({ error: message }), usingCreationGrant: !!fragment('start'),
    onSnapshot: (revision, content) => receiveSnapshot.current?.(revision, content),
    change: (draft) => {
      if (current.current.access !== 'edit') return
      if (!current.current.dirty) editBase.current = state.draft
      update({ draft, dirty: true, error: '' })
    },
    reload: useCallback(() => {
      const now = current.current
      if (now.room) void sync(now.room, now.draft)
    }, [sync]),
    save: () => persist(false),
    rewrite,
    publish: () => persist(true),
    /** One person keeps one name: in the space's member list, on the page and in comments. */
    known: (account) => {
      if (account === name.current) return
      if (account === '创作者') void workspaceApi('session', 'PATCH', { name: name.current }).then(() => window.dispatchEvent(new Event('inkflow:space')), () => {})
      else if (madeUp.test(name.current)) called(account)
    },
    setAuthor: (value) => {
      called(value)
      // Someone here by link has no account to rename.
      void workspaceApi('session', 'PATCH', { name: name.current }).then(() => window.dispatchEvent(new Event('inkflow:space')), () => {})
    },
  }
  function called(value: string) {
      name.current = value.trim().slice(0, 60) || '协作者'
      identify(name.current)
      writePreference('author', name.current)
      window.dispatchEvent(new CustomEvent('inkflow:author', { detail: name.current }))
      if (socket.current?.readyState === WebSocket.OPEN)
        socket.current.send(JSON.stringify({ type: 'identity', name: name.current }))
  }
}
