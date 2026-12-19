import { RequestError, type InkflowClient } from '../../sdk/client'
import type { Project } from '../../src/domain'
import type { WorkspaceInfo } from '../workspace-api'

export const messageFor = (error: unknown) =>
  error instanceof RequestError ? error.message : '连接失败，请检查网络。'

// A project picked in a different tab must not redirect a pending upload or creation.
export function rememberDestination(roomId: string, projectId: string) {
  try { sessionStorage.setItem('inkflow.destination:' + roomId, projectId) } catch { /* Optional view preference. */ }
}

export function destinationFor(roomId: string | undefined, info: WorkspaceInfo) {
  if (roomId) {
    try {
      const id = sessionStorage.getItem('inkflow.destination:' + roomId)
      if (id && info.workspaces.some(space => space.projects.some(project => project.id === id))) return id
    } catch { /* Storage disabled. */ }
  }
  return info.activeProject
}

export async function createRoom(client: InkflowClient, project: Project, grant: string, projectId?: string) {
  if (grant) return client.create(project, grant)
  if (!projectId) {
    const response = await fetch('/api/session', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new RequestError(response.status,
      response.status === 403 ? '无法创建个人空间，请检查浏览器是否允许保存登录信息。' : '无法打开空间，请稍后重试。')
    projectId = (await response.json() as WorkspaceInfo).activeProject
  }
  if (!projectId) throw new RequestError(403, '请选择可以编辑的项目。')
  const result = await client.create(project, undefined, projectId)
  rememberDestination(result.id, projectId)
  return result
}

export function readPreference(name: string) {
  try {
    return localStorage.getItem('inkflow.' + name) || ''
  } catch {
    return ''
  }
}

export function writePreference(name: string, value: string) {
  try {
    localStorage.setItem('inkflow.' + name, value)
  } catch { /* Private browsing may disable persistent preferences. */ }
}

export function downloadProject(project: Project) {
  const file = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = project.title.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 64) + '.inkflow.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
