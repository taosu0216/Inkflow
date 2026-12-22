import { useEffect, useRef, useState, type ReactNode } from 'react'
import Upload from 'kubai-icons-react/line/icons/upload'
import Arrow from 'kubai-icons-react/line/icons/arrow-right'
import Check from 'kubai-icons-react/line/icons/check'
import { manifest, parseProject, type Project } from '../../src/domain'
import { templates } from '../templates'
import { client, messageFor, type StudioProps } from '../session'
import { workspaceApi, type WorkspaceInfo } from '../workspace-api'
import { createRoom, destinationFor } from './api'
import { kindIcons } from './kinds'
import Package from '../bundle/Upload'

const blank: Project[] = [
  templates.find(item => item.title === '空白网页')!,
  { title: '我的应用', kind: 'react', files: {
    'main.tsx': `import React, { useState, type ReactNode } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return <main>
    <h1>我的应用</h1>
    <button onClick={() => setCount(count + 1)}>点击次数 {count}</button>
  </main>
}`,
    'styles.css': 'body { margin: 0; color: #1a1b1e; font: 16px system-ui }\nmain { padding: 8% }\nbutton { cursor: pointer; font: inherit; padding: .5em 1em }',
  } },
  { title: '我的笔记', kind: 'markdown', files: { 'index.md': '# 我的笔记\n\n写下你的想法。' } },
]

const labels = { html: '网页', react: 'React', markdown: 'Markdown', document: '文档', board: '白板', bundle: '应用' }

export default function NewWork({ session, close }: { session: StudioProps; close: () => void }) {
  const [target, aim] = useState<string>()
  useEffect(() => { workspaceApi<WorkspaceInfo>('session').then(info => aim(destinationFor(session.room?.id, info)), () => { /* Uploading makes the space. */ }) }, [session.room?.id])
  const [project, choose] = useState<Project>()
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const ticket = useRef(0)
  const [loaded, setLoaded] = useState(false)
  function select(candidate: Project, fromFile = false) {
    ticket.current++
    choose(candidate)
    setError('')
    setLoaded(fromFile)
    setImporting(false)
  }

  async function native(kind: 'document' | 'board') {
    const request = ++ticket.current
    setImporting(true)
    try {
      const { createDocument, createBoard } = await import('../native')
      if (request === ticket.current) select(kind === 'document' ? createDocument() : createBoard())
    } catch {
      if (request === ticket.current) {
        setError('编辑器加载失败，请重试。')
        setImporting(false)
      }
    }
  }

  async function importFile(source: File) {
    const request = ++ticket.current
    setImporting(true)
    setError('')
    choose(undefined)
    try {
      if (source.size > 5 * 1024 * 1024) throw Error()
      const candidate = parseProject(JSON.parse(await source.text()))
      if (request !== ticket.current) return
      if (candidate?.kind === 'bundle') setError('这是作品包，请用下面的「上传 ZIP 作品包」。')
      else if (candidate) select(candidate, true)
      else setError('草稿缺少必要文件或超出大小限制。')
    } catch {
      if (request === ticket.current) setError('无法读取草稿。请选择 inkFlow 导出的 JSON 文件。')
    } finally {
      if (request === ticket.current) setImporting(false)
    }
  }

  if (project) return <CreateForm initialTitle={project.title} session={session} busy={session.busy}
    create={(title, projectId) => session.create({ ...project, title }, projectId)} cancel={() => choose(undefined)}>
    {loaded && <p>导入后会运行作品中的代码，请确认文件来源可信。</p>}
  </CreateForm>

  return <div className="if-stack">
    <div className="if-kinds">
      {(['document', 'board'] as const).map(kind => {
        const Icon = kindIcons[kind]
        return <button key={kind} onClick={() => void native(kind)}><Icon size={24} strokeWidth={1.5} />{labels[kind]}</button>
      })}
      {blank.map(item => {
        const Icon = kindIcons[item.kind]
        return <button key={item.kind} onClick={() => select(item)}><Icon size={24} strokeWidth={1.5} />{labels[item.kind]}</button>
      })}
    </div>
    <div><h3>使用模板</h3>
      {templates.filter(t => t !== blank[0]).map(item => {
        const Icon = kindIcons[item.kind]
        return <button key={item.title} className="if-row" onClick={() => select(item)}>
          <Icon size={18} strokeWidth={1.75} /><span>{item.title}</span><small>{labels[item.kind]}</small>
        </button>
      })}
    </div>
    <label className="if-secondary if-upload" data-kubai-trigger>
      {importing ? <Check trigger="auto" size={16} /> : <Upload trigger="auto" size={16} />}
      {importing ? '正在读取…' : '导入 inkFlow 草稿'}
      <input aria-label="导入 inkFlow 草稿" type="file" accept=".json,application/json"
        onChange={e => {
          const source = e.target.files?.[0]
          if (source) void importFile(source)
          e.target.value = ''
        }} />
    </label>
    {error && <p role="alert">{error}</p>}
    <Package room={session.access === 'edit' ? session.room : undefined} project={session.draft} close={close} projectId={target} />
  </div>
}

export function CopyPublished({ project, close }: { project: Project; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [copying, setCopying] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  async function copy(title: string, projectId: string) {
    if (project.kind !== 'document' && project.kind !== 'board') return
    setCopying(true)
    setError('')
    try {
      // Embedded controls need their collection definitions, but records, external
      // connections and server code belong to the original project.
      const file = project.kind + '.json'
      const { version, update } = JSON.parse(project.files[file])
      const files: Project['files'] = {
        [file]: JSON.stringify({ version, epoch: crypto.randomUUID(), update }),
      }
      const collections = Object.fromEntries(Object.entries(manifest(project).collections).filter(([, scope]) => scope !== 'server'))
      if (Object.keys(collections).length) files['inkflow.json'] = JSON.stringify({ collections })
      const room = await createRoom(client, { title, kind: project.kind, files }, '', projectId)
      // The copy is made on the public page, so its address names the source of the files.
      if (project.kind === 'document') await client.copyAssets(room, location.pathname.split('/')[2])
      location.assign(client.inviteUrl(room))
    } catch (error) {
      setError(messageFor(error))
      setCopying(false)
    }
  }

  return <dialog className="if-ui if-copy" ref={dialog} aria-label="复制并编辑"
    onCancel={event => {
      if (copying) event.preventDefault()
      else close()
    }}>
    <h2>复制并编辑</h2>
    <CreateForm initialTitle={project.title.slice(0, 115) + ' · 副本'} busy={copying} create={copy} cancel={close}>
      <p>你可以邀请同伴一起改副本。副本只保留公开内容，不带走原稿的评论、数据和外部授权。</p>
      {error && <p role="alert">{error}</p>}
    </CreateForm>
  </dialog>
}

function CreateForm({ initialTitle, busy, create, cancel, session, children }: {
  initialTitle: string
  busy: boolean
  create: (title: string, projectId: string) => Promise<void>
  cancel: () => void
  session?: StudioProps
  children?: ReactNode
}) {
  const [title, setTitle] = useState(initialTitle)
  const [destinations, setDestinations] = useState<WorkspaceInfo>()
  const [projectId, setProjectId] = useState('')
  const [destinationError, setDestinationError] = useState(false)
  const roomId = session?.room?.id
  const hasGrant = session?.usingCreationGrant
  const ready = hasGrant || !!projectId
  const writable = (role: string) => role === 'owner' || role === 'edit'
  // With one place to save there is nothing to choose.
  const choose = !projectId || (destinations?.workspaces.filter(space => writable(space.role)).flatMap(space => space.projects).length ?? 0) > 1

  useEffect(() => {
    if (hasGrant || destinations || destinationError) return
    let active = true
    workspaceApi<WorkspaceInfo>('session', 'POST', {}).then(info => {
      if (!active) return
      const current = destinationFor(roomId, info)
      setDestinations(info)
      if (info.workspaces.some(space => (space.role === 'edit' || space.role === 'owner') &&
        space.projects.some(item => item.id === current))) setProjectId(current)
    }).catch(() => { if (active) setDestinationError(true) })
    return () => { active = false }
  }, [roomId, destinations, destinationError, hasGrant])

  return <form className="if-stack" aria-busy={busy} onSubmit={e => {
    e.preventDefault()
    if (title.trim() && ready && !busy) void create(title.trim(), projectId)
  }}>
    {children}
    <label className="if-label">作品名称
      <input className="if-input" disabled={busy} autoFocus onFocus={e => e.target.select()} value={title}
        onChange={e => setTitle(e.target.value)} maxLength={120} aria-label="作品名称" />
    </label>
    {!hasGrant && (destinationError ? <div className="if-actions">
      <p role="alert">无法读取项目，已保留作品内容。</p>
      <button type="button" className="if-secondary" onClick={() => setDestinationError(false)}>重新读取项目</button>
    </div> : destinations && choose && <label className="if-label">保存到项目
      <select aria-label="保存到项目" className="if-input" value={projectId} disabled={busy}
        onChange={event => setProjectId(event.target.value)}>
        {!projectId && <option value="" disabled>请选择可编辑的项目</option>}
        {destinations.workspaces.map(space => <optgroup key={space.id} label={space.name} disabled={!writable(space.role)}>
          {space.projects.map(item => <option key={item.id} value={item.id}>{space.name} / {item.name}</option>)}
        </optgroup>)}
      </select>
    </label>)}
    {(session?.dirty || session?.pending) && <p>请保存当前作品，再新建作品。</p>}
    <div className="if-actions">
      <button type="button" className="if-secondary" disabled={busy} onClick={cancel}>{session ? '重新选择' : '取消'}</button>
      {session?.dirty ? <button type="button" className="if-primary" onClick={() => void session.save()} disabled={busy || session.conflict}>
        保存当前作品
      </button> : <button className="if-primary" type="submit" disabled={!ready || !title.trim() || busy || session?.pending}>
        {busy ? '正在创建…' : '创建并打开'}<Arrow trigger="auto" size={17} />
      </button>}
    </div>
  </form>
}
