import { RequestError, type InkflowClient, type Room } from './client.ts'
import type { Project } from '../src/domain.ts'
export { packageFiles, packageLimits, validFile, validateFiles, readArchive } from '../src/archive.ts'

export function versionOf(project: Project) {
  if (project.kind === 'bundle') {
    try {
      const id = JSON.parse(project.files['inkflow.bundle.json']).id
      if (typeof id === 'string' && /^[\da-f-]{36}$/.test(id)) return id
    } catch { /* Handle invalid metadata as a missing bundle. */ }
  }
  throw new RequestError(400, '找不到作品包版本。')
}

type Target = { room: Room; revision: number } | { grant?: string; project?: string }

function roomPath(id: string, published = false) {
  if (!/^[\w-]+$/.test(id)) throw new RequestError(400, '作品编号无效。')
  return (published ? '/api/p/' : '/api/rooms/') + id + '/bundle'
}

async function check(response:Response) {
  if (response.ok) return response
  const detail = await response.json().catch(() => ({})) as { message?: string }
  if (typeof detail.message === 'string') throw new RequestError(response.status, detail.message)
  const { status } = response
  throw new RequestError(status,
    status === 401 || status === 403 ? '没有访问权限，请检查登录状态或邀请链接。'
      : status === 404 ? '找不到这个版本的作品包。'
        : status === 409 ? '已有新版本。请保留本地改动，读取最新版本。'
          : status === 413 ? '作品包超出大小或文件数量限制。'
            : status === 400 ? '请检查 ZIP 的目录、文件和权限声明。' : '作品包服务暂不可用。')
}

export async function uploadBundle(client: InkflowClient, data: Uint8Array, target: Target & { title: string }) {
  const updating = 'room' in target
  const url = new URL(updating ? roomPath(target.room.id) : '/api/bundles', client.origin)
  const title = target.title.trim()
  if (!title || title.length > 120) throw new RequestError(400, '作品名称需为 1 至 120 个字。')
  url.searchParams.set('title', title)
  if (updating) url.searchParams.set('revision', String(target.revision))
  else if (target.project) url.searchParams.set('project', target.project)
  const response = await check(await client.transferBundle(url.href, updating ? target.room.key : target.grant,data))
  const saved=await response.json() as {id:string;revision:number;key?:string}
  return {...saved,key:saved.key||(updating?target.room.key:'')}
}

export async function downloadBundle(client: InkflowClient, version: string,
  target: { publishedId: string } | { room: Room; source?: boolean }) {
  const published = 'publishedId' in target
  const url = new URL(roomPath(published ? target.publishedId : target.room.id, published), client.origin)
  url.searchParams.set('version', version)
  if (!published && target.source) url.searchParams.set('source', '1')
  const response = await check(await client.transferBundle(url.href,published?undefined:target.room.key))
  return new Uint8Array(await response.arrayBuffer())
}
