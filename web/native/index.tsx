import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Awareness } from 'y-protocols/awareness'
import { applyUpdate, type Doc } from 'yjs'
import { fromBase64 } from 'lib0/buffer'
import type { Project } from '../../src/domain'
import { encodeNative } from '../../src/native'
import { nativeData, openNative, saveNative } from './model'
import { connectRoom, type RoomEvents, type Connection } from './session'
import { identity, type NativeActions } from './toolbar'
import { announce } from './presence'
import { downloadProject } from '../shell/api'
import './native.css'
import Whiteboard from './Board'
import Document from './Document'

export { createBoard, createDocument, documentBlocks, openNative, readShapes, saveNative } from './model'
export type { BoardShape } from './model'

export type NativeSurfaceProps = RoomEvents & NativeActions & {
  project: Project
  room?: { id: string; key: string }
  readOnly?: boolean
  publishedId?: string
  /** Local editors emit snapshots. Room editors persist over the collaboration channel. */
  onChange?: (project: Project) => void
  onSnapshot?: (revision: number, content: string) => void
  draftRef?: Ref<() => Project>
}

const warning = {
  offline: '连接中断。改动保存在此设备，联网后会同步。',
  uncached: '浏览器无法暂存改动。请保持页面打开，等待保存。',
  limit: '内容超出容量，改动未保存。请下载副本。',
  replaced: '作品已恢复到其他版本。请下载未同步的改动。',
  revoked: '编辑权限已失效。请使用新的编辑链接。',
  deleted: '这件作品已被删除。没同步的改动保存在这台设备上，恢复后会补上。',
  outdated: '页面版本旧了。请刷新页面，没同步的改动保存在这台设备上。',
  error: '无法同步改动。请下载副本，重新打开作品。',
}

function Editor({ epoch, replaced, retry, localCopy, ...props }: NativeSurfaceProps & {
  epoch: string
  replaced: boolean
  retry: () => void
  keepLocal: (draft: Project) => void
  localCopy?: Project
}) {
  const { project, readOnly = false, publishedId } = props
  const current = useRef(props)
  current.current = props
  const [data, setData] = useState<{ doc: Doc; awareness?: Awareness } | null>()
  const [status, setConnection] = useState<Connection>()
  const connection = replaced ? 'replaced' : status
  const [pending, setPending] = useState(false)
  const rendered = useRef(project)
  const session = useRef<ReturnType<typeof connectRoom> | undefined>(undefined)
  const reload = () => current.current.onReload ? current.current.onReload() : location.reload()

  useEffect(() => {
    const { project, room } = current.current
    let doc: Doc
    try {
      doc = openNative(project)
    } catch {
      setData(null)
      return
    }
    let awareness: Awareness | undefined
    let unsent = false
    const rename = (event: Event) => awareness?.setLocalStateField('user', identity(doc.clientID, (event as CustomEvent<string>).detail))
    if (!readOnly && room) {
      setConnection('connecting')
      awareness = new Awareness(doc)
      awareness.setLocalStateField('user', identity(doc.clientID))
      window.addEventListener('inkflow:author', rename)
      session.current = connectRoom({
        room, epoch, doc, awareness,
        onStatus: setConnection,
        onSaved: revision => {
          current.current.onSaved?.(revision)
          // A peer can save while this tab still has unsent edits. Those edits
          // cannot stand in for an acknowledged revision of the document.
          if (!unsent) current.current.onSnapshot?.(revision, encodeNative(doc, epoch))
        },
        onReload: reload,
        onPending: value => {
          unsent = value
          setPending(value)
          current.current.onPending?.(value)
        },
      })
    } else if (!readOnly) {
      doc.on('update', () => current.current.onChange?.(saveNative(current.current.project, doc)))
    }
    setData({ doc, awareness })
    return () => {
      window.removeEventListener('inkflow:author', rename)
      session.current?.disconnect()
      // The permission stream may switch the room to read-only before the editor
      // receives its revocation. Preserve the local document before tearing it down.
      if (unsent) current.current.keepLocal(saveNative(current.current.project, doc))
      doc.destroy()
    }
  }, [epoch, readOnly])

  useEffect(() => data?.awareness && announce(data.doc, data.awareness), [data])

  // A new epoch remounts this editor. Within one epoch a read-only room
  // receives snapshots, which can merge without losing inputs or camera position.
  useEffect(() => {
    if (!readOnly || !props.room || !data || rendered.current === project) return
    try {
      applyUpdate(data.doc, fromBase64(nativeData(project).update), 'snapshot')
      rendered.current = project
    } catch {
      setData(null)
    }
  }, [readOnly, props.room, project, data])

  const draft = () => data ? saveNative(project, data.doc) : project
  useImperativeHandle(props.draftRef, () => draft, [data, project])
  if (data === null) return <div role="alert">无法读取作品内容。</div>
  if (!data) return null

  const Surface = project.kind === 'board' ? Whiteboard : Document
  const download = () => downloadProject(draft())
  return <section className={'ink-native ink-' + project.kind} aria-label={project.title}>
    <Surface {...data} project={project} room={props.room} publishedId={publishedId} connection={connection}
      pending={pending} readOnly={readOnly} actions={props.actions} menu={props.menu} onAnnotate={props.onAnnotate} margin={props.margin} presenting={props.presenting}
      threads={props.threads} onThread={props.onThread} />
    {readOnly && localCopy && <div className="ink-warning" role="status">
      编辑权限已变更。未同步的内容只保存在本机，离开前请下载。
      {/* Once it is a file, nothing is lost by moving on. */}
      <button onClick={() => { downloadProject(localCopy); props.onPending?.(false) }}>下载副本</button>
    </div>}
    {connection && connection !== 'online' && connection !== 'connecting' &&
      <div className="ink-warning" role="status">
        {warning[connection]}
        {pending && <button onClick={download}>下载副本</button>}
        {connection === 'outdated' && <button onClick={() => location.reload()}>刷新页面</button>}
        {/* Opening again drops what is kept here, which a deleted work still needs. */}
        {connection !== 'offline' && connection !== 'uncached' && connection !== 'outdated' && connection !== 'deleted' &&
          <button onClick={() => {
            if (pending) download()
            session.current?.discard()
            retry()
            reload()
          }}>
            {pending ? '下载并打开最新版本' : '重新打开'}
          </button>}
      </div>}
  </section>
}

/** Pass a room for live editing, or readOnly to render an isolated snapshot. */
export default function NativeSurface(props: NativeSurfaceProps) {
  // A live restore must not unmount an unsent local branch before the author can keep a copy.
  const [attempt, setAttempt] = useState(0)
  const [unsent, hold] = useState<{ id?: string; epoch: string; project: Project }>()
  const [backup, keep] = useState<{ room: string; project: Project }>()
  let epoch: string
  try {
    epoch = nativeData(props.project).epoch ?? ''
  } catch {
    return <div role="alert">无法读取作品内容。</div>
  }
  const stale = unsent && unsent.id === props.room?.id && !props.readOnly && unsent.epoch !== epoch ? unsent : undefined
  const project = stale?.project ?? props.project
  const active = stale?.epoch ?? epoch
  const key = [props.room?.id, props.room?.key, props.readOnly, project.kind, active, attempt].join('/')
  return <Editor key={key} {...props} project={project} epoch={active} replaced={!!stale}
    keepLocal={copy => { if (props.room) keep({ room: props.room.id, project: copy }) }}
    localCopy={backup && backup.room === props.room?.id ? backup.project : undefined}
    retry={() => setAttempt(n => n + 1)}
    onPending={pending => {
      hold(pending ? { id: props.room?.id, epoch: active, project } : undefined)
      if (!pending) keep(undefined)
      props.onPending?.(pending)
    }}
    onReload={() => {
      if (props.onReload) props.onReload()
      else location.reload()
    }} />
}
