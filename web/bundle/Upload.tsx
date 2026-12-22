import { useState } from 'react'
import Download from 'kubai-icons-react/line/icons/download'
import { FileArchive } from 'lucide-react'
import { downloadBundle, packageLimits, readArchive, uploadBundle, versionOf } from '../../sdk/archive'
import { InkflowClient, RequestError, type Room } from '../../sdk/client'
import type { Project } from '../../src/domain'
import { messageFor, rememberDestination } from '../shell/api'
import { go } from '../shell/router'
import { workspaceApi } from '../workspace-api'

type Props = { room?: Room; project: Project; close: () => void; projectId?: string; revision?: number }

export default function Upload({ room, project, close, projectId, revision }: Props) {
  const [file, select] = useState<{ bytes: Uint8Array; count: number; version?: number }>()
  const [name, rename] = useState('')
  const [replace, replaceCurrent] = useState(false)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const current = room && project.kind === 'bundle' ? room : undefined
  const client = new InkflowClient(location.origin)

  async function run(task: () => Promise<void>) {
    wait(true)
    report('')
    try { await task() }
    catch (error) { report(messageFor(error)) }
    finally { wait(false) }
  }

  async function inspect(source: File) {
    select(undefined)
    if (source.size > packageLimits.compressed) throw new RequestError(413, '作品包最大 4 MiB。')
    const bytes = new Uint8Array(await source.arrayBuffer())
    const files = readArchive(bytes)
    let version = revision
    if (current && !version) {
      const latest = await client.read(current)
      if (latest.draft.kind === 'bundle' && versionOf(latest.draft) === versionOf(project)) version = latest.revision
    }
    replaceCurrent(false)
    select({ bytes, count: Object.keys(files).length, version })
    rename(source.name.replace(/\.zip$/i, '').slice(0, 120))
  }

  async function submit() {
    if (!file || !name.trim()) return
    if (!projectId && !replace) await workspaceApi('session', 'POST', {})
    const saved = await uploadBundle(client, file.bytes, replace && current && file.version ?
      { title: name, room: current, revision: file.version } : { title: name, project: projectId })
    close()
    if (replace) location.reload()
    else {
      if (projectId) rememberDestination(saved.id, projectId)
      go(client.inviteUrl({ id: saved.id, key: saved.key || '' }))
    }
  }

  async function download() {
    if (!current) return
    const data = await downloadBundle(client, versionOf(project), { room: current, source: true })
    const url = URL.createObjectURL(new Blob([data], { type: 'application/zip' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = project.title.replace(/[^\p{L}\p{N}_ .-]/gu, '_') + '.zip'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="if-stack">
    <label className="if-secondary if-upload" data-kubai-trigger>
      <FileArchive size={17} strokeWidth={1.75} />{file ? '更换 ZIP' : '上传 ZIP 作品包'}
      <input type="file" accept=".zip,application/zip" aria-label="上传 ZIP 作品包" disabled={busy}
        onChange={event => {
          const selected = event.target.files?.[0]
          if (selected) void run(() => inspect(selected))
          event.target.value = ''
        }} />
    </label>
    {current && !file && <button className="if-secondary" disabled={busy} onClick={() => void run(download)}>
      <Download size={16} trigger="auto" />下载当前作品包和源码
    </button>}
    {file && <>
      <p>共 {file.count} 个文件。请确认来源可信。发布时，读者能下载前端文件。</p>
      {current && file.version && <div className="if-tabs">
        <button aria-pressed={!replace} disabled={busy} onClick={() => replaceCurrent(false)}>创建新作品</button>
        <button aria-pressed={replace} disabled={busy} onClick={() => { replaceCurrent(true); rename(project.title) }}>更新当前作品</button>
      </div>}
      {replace && <p>这会更新第 {file.version} 版草稿。已发布的内容保持原样。</p>}
      <input className="if-input" value={name} disabled={busy} maxLength={120} aria-label="作品包名称"
        onChange={event => rename(event.target.value)} />
      <div className="if-actions">
        <button className="if-secondary" disabled={busy} onClick={() => { select(undefined); report('') }}>取消</button>
        <button className="if-primary" disabled={busy || !name.trim()} onClick={() => void run(submit)}>
          {replace ? '确认更新' : '创建并打开'}
        </button>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>
}
