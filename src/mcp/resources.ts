import { commentPlace, describeNative } from '../native'
import type { RoomComment } from '../room/types'
import { Api, Failure, filePath, invalid } from './api'

const names = {
  draft: '草稿', published: '发布内容', history: '版本记录', comments: '评论', mentions: '提及', feedback: '反馈',
}
export function uri(room: string, topic: string) {
  return 'inkflow://rooms/' + room + '/' + topic
}

export function resource(api: Api, address: unknown) {
  const parsed = typeof address === 'string' && /^inkflow:\/\/rooms\/([\w-]+)\/(.+)$/.exec(address)
  if (!parsed) invalid('资源地址无效。')
  const [, id, topic] = parsed
  if (topic.startsWith('files/')) filePath(topic.slice(6))
  else if (!Object.hasOwn(names, topic)) invalid('资源地址无效。')
  return { room: api.room(id), topic }
}

export function describeChanges(topic: string, event: string) {
  if (event === 'history') return topic === 'history'
  if (event === 'comment') return topic === 'comments' || topic === 'mentions'
  if (event === 'feedback') return topic === 'feedback'
  if (event === 'publish') return topic === 'published' || topic === 'history'
  if (event === 'save' || event === 'restore') return topic === 'draft' || topic === 'history' || topic.startsWith('files/')
  return false
}

export async function listResources(api: Api) {
  const rooms = await api.rooms()
  const resources = rooms.flatMap(room => Object.entries(names).map(([topic, label]) => ({
    uri: uri(room.id, topic), name: room.title + ' · ' + label, mimeType: 'application/json',
  })))
  if (api.bound) {
    const { draft } = await api.snapshot(api.bound)
    for (const file of Object.keys(draft.files)) {
      resources.push({ uri: uri(api.bound, 'files/' + file), name: file, mimeType: 'text/plain' })
    }
  }
  return { resources }
}

export async function readFile(api: Api, room: string, path: unknown) {
  const file = filePath(path)
  const { revision, draft } = await api.snapshot(room)
  if (!Object.hasOwn(draft.files, file)) throw new Failure(-32002, '找不到文件。')
  return { path: file, content: draft.files[file], revision }
}

/** The blocks a decision refers to. Web pages have none, and their values explain themselves. */
export async function blocksOf(api: Api, room: string) {
  const { draft } = await api.snapshot(room)
  return draft.kind === 'document' ? (describeNative(draft) as { blocks?: unknown[] }).blocks : []
}

export async function comments(api: Api, room: string, mention?: string, after?: unknown) {
  const all = await api.read<RoomComment[]>('/api/rooms/' + room + '/comments')
  const cursor = after === undefined ? -1 : all.findIndex(c => c.id === after)
  if (after !== undefined && cursor < 0) invalid('请提供上次读取的评论编号。')
  return all.slice(cursor + 1).filter(comment =>
    mention === undefined || (mention ? comment.mentions.includes(mention) : comment.mentions.length > 0))
}

/** Add a readable place beside each opaque anchor. */
export async function located(api: Api, room: string, items: RoomComment[]) {
  if (!items.some(item => item.anchor)) return items
  const { draft } = await api.snapshot(room)
  return items.map(item => item.anchor ? { ...item, place: commentPlace(draft, item.anchor) } : item)
}

export async function readResource(api: Api, address: unknown) {
  const { room, topic } = resource(api, address)
  const file = topic.startsWith('files/')
  const content = file ? (await readFile(api, room, topic.slice(6))).content
    : topic === 'draft' ? await api.snapshot(room).then(({ draft, revision }) => ({ draft, revision }))
    : topic === 'published' ? await api.read('/api/p/' + room)
    : topic === 'history' ? await api.read('/api/rooms/' + room + '/history')
    : topic === 'feedback' ? await api.read('/api/rooms/' + room + '/feedback')
    : await comments(api, room, topic === 'mentions' ? '' : undefined)
  return { contents: [{
    uri: address, mimeType: file ? 'text/plain' : 'application/json', text: file ? content : JSON.stringify(content),
  }] }
}
