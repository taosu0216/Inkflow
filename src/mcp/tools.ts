import { object } from '../http'
import { Api, Failure, filePath, identifier, invalid, stale, type Params } from './api'
import { comments, readFile } from './resources'

const text = { type: 'string' }
const revision = { type: 'integer', minimum: 1, description: '读取草稿时收到的版本号' }
const path = { type: 'string', description: '作品内的相对路径' }
const changes = {
  type: 'array', minItems: 1, maxItems: 64,
  description: '按顺序修改同一份作品。文档段落从 0 开始编号。白板用已有图形编号，新增图形要指定 id 和 type。',
  items: { oneOf: [
    {type:'object',additionalProperties:false,required:['op','index','deleteCount','blocks'],properties:{
      op:{const:'splice'},index:{type:'integer',minimum:0},deleteCount:{type:'integer',minimum:0},blocks:{type:'array',items:{type:'object'}},
    }},
    {type:'object',additionalProperties:false,required:['op','shape'],properties:{
      op:{const:'add'},shape:{type:'object',required:['id','type'],properties:{id:text,type:text}},
    }},
    {type:'object',additionalProperties:false,required:['op','id','changes'],properties:{
      op:{const:'update'},id:text,changes:{type:'object'},
    }},
    {type:'object',additionalProperties:false,required:['op','id'],properties:{op:{const:'remove'},id:text}},
  ] },
}
const draft = {
  type: 'object', required: ['title', 'kind', 'files'], additionalProperties: false,
  properties: {
    title: text, kind: { enum: ['html', 'markdown', 'react', 'document', 'board', 'bundle'] },
    files: { type: 'object', additionalProperties: text },
  },
}
type Definition = {
  name: string; description: string; properties: Record<string, object>
  required?: string[]; readOnly?: boolean; workspace?: boolean; destructive?: boolean
}

const definitions: Definition[] = [
  { name: 'list_rooms', description: '列出可访问的作品。', properties: {}, readOnly: true },
  { name: 'list_projects', description: '列出工作区和项目。', properties: {}, workspace: true, readOnly: true },
  { name: 'create_room', description: '创建草稿。可指定所属项目。', properties: { draft, project: text }, required: ['draft'], workspace: true },
  { name: 'read_room', description: '读取草稿、版本号和发布内容。', properties: {}, readOnly: true },
  { name: 'read_composition', description: '按段落读取文档，或按图形读取白板。返回结构化内容和版本号。', properties: {}, readOnly: true },
  { name: 'patch_composition', description: '修改文档段落或白板图形。所有修改一起保存。发生版本冲突时请重新读取并核对位置。', properties: { changes, revision }, required: ['changes','revision'], destructive: true },
  { name: 'write_room', description: '替换整个草稿。保存前请检查版本号和文件清单。', properties: { draft, revision }, required: ['draft', 'revision'], destructive: true },
  { name: 'read_file', description: '读取单个源文件及其版本号。', properties: { path }, required: ['path'], readOnly: true },
  { name: 'write_file', description: '新增或替换单个源文件，保留其他文件。', properties: { path, content: text, revision }, required: ['path', 'content', 'revision'], destructive: true },
  { name: 'remove_file', description: '从草稿中删除一个文件。', properties: { path, revision }, required: ['path', 'revision'], destructive: true },
  { name: 'list_history', description: '读取版本记录及当前发布版本。', properties: {}, readOnly: true },
  { name: 'label_version', description: '给版本命名。expected 填原名，没有名称时填空串。label 为空时移除名称。', properties: { revision, label: text, expected: text }, required: ['revision','label','expected'] },
  { name: 'read_version', description: '读取指定版本的全部文件。', properties: { revision }, required: ['revision'], readOnly: true },
  { name: 'restore_version', description: '把指定旧版保存为新草稿。公开内容保持原样。', properties: { revision, from: { type: 'integer', minimum: 1, description: '要恢复的旧版本号' } }, required: ['revision', 'from'], destructive: true },
  { name: 'publish', description: '公开指定版本，更新读者链接。请先取得发布授权。', properties: { revision }, required: ['revision'], destructive: true },
  { name: 'unpublish', description: '撤下公开内容。草稿和记录保留。', properties: { revision }, required: ['revision'], destructive: true },
  { name: 'list_comments', description: '读取评论和回复。after 填上次读到的评论编号。', properties: { after: text }, readOnly: true },
  { name: 'list_mentions', description: '读取提到某人的评论和回复。可按姓名和上次读到的评论编号筛选。', properties: { name: text, after: text }, readOnly: true },
  { name: 'add_comment', description: '发布评论。可用 @名字 提及成员，或填 parentId 回复讨论。', properties: { text, author: text, anchor: text, parentId: text }, required: ['text'] },
  { name: 'resolve_comment', description: '解决或重新打开一条讨论。', properties: { id: text, resolved: { type: 'boolean' } }, required: ['id', 'resolved'] },
]

export function tools(api: Api) {
  return definitions.filter(tool => !tool.workspace || !api.bound).map(tool => {
    const includeRoom = !api.bound && !tool.workspace && tool.name !== 'list_rooms'
    const properties = includeRoom ? { room: text, ...tool.properties } : tool.properties
    const required = [...(tool.required || []), ...(includeRoom ? ['room'] : [])]
    return {
      name: tool.name, description: tool.description,
      inputSchema: { type: 'object', properties, required, additionalProperties: false },
      annotations: { readOnlyHint: !!tool.readOnly, destructiveHint: !!tool.destructive },
    }
  })
}

async function run(api: Api, name: string, args: Params): Promise<unknown> {
  if (name === 'list_rooms') return { rooms: await api.rooms() }
  if (name === 'list_projects') return api.read('/api/session')
  if (name === 'create_room') {
    const query = args.project === undefined ? '' : '?project=' + identifier(args.project)
    const { id, revision } = await api.read<{ id: string; revision: number }>('/api/rooms' + query, 'POST', args.draft)
    return { id, revision, url: api.origin + '/room/' + id }
  }
  const room = api.room(args.room)
  const base = '/api/rooms/' + room
  const { revision, path } = args
  switch (name) {
    case 'read_room': return api.snapshot(room)
    case 'read_composition': return api.read(base + '/composition')
    case 'patch_composition': return api.read(base + '/composition', 'PATCH', {revision, changes:args.changes})
    case 'write_room': return api.read(base, 'PUT', { revision, draft: args.draft })
    case 'read_file': return readFile(api, room, path)
    case 'write_file':
    case 'remove_file': {
      const file = filePath(path)
      const snapshot = await api.snapshot(room)
      if (snapshot.revision !== revision) stale()
      const draft = snapshot.draft
      if (name === 'remove_file') {
        if (!Object.hasOwn(draft.files, file)) throw new Failure(-32002, '文件不存在。')
        delete draft.files[file]
      } else {
        if (typeof args.content !== 'string') invalid()
        draft.files[file] = args.content
      }
      return api.read(base, 'PUT', { revision, draft })
    }
    case 'list_history': return api.read(base + '/history')
    case 'label_version': return api.read(base+'/history/'+revision,'PATCH',{label:args.label,expected:args.expected})
    case 'read_version': return api.read(base + '/history/' + revision)
    case 'restore_version': return api.read(base + '/restore', 'POST', { revision, from: args.from })
    case 'publish':
      await api.read(base + '/publish', 'POST', { revision })
      return { revision, url: api.origin + '/p/' + room }
    case 'unpublish': return api.read(base + '/unpublish', 'POST', { revision })
    case 'list_comments': return comments(api, room, undefined, args.after)
    case 'list_mentions': return comments(api, room, String(args.name ?? '').replace(/^@/, ''), args.after)
    case 'add_comment': return api.read(base + '/comments', 'POST', {
      text: args.text, author: args.author ?? 'AI 助手', anchor: args.anchor, parentId: args.parentId,
    })
    case 'resolve_comment':
      return api.read(base + '/comments/' + identifier(args.id), 'PATCH', { resolved: args.resolved })
    default: invalid('找不到这项工具。')
  }
}

export async function callTool(api: Api, params: Params) {
  const tool = tools(api).find(t => t.name === params.name)
  if (!tool) invalid('找不到这项工具。')
  const args = params.arguments ?? {}
  const { properties, required } = tool.inputSchema
  if (!object(args) || required.some(key => !Object.hasOwn(args, key))) invalid()
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key)) invalid()
    const prop = (properties as Record<string, {type: string}>)[key]
    if (prop.type === 'integer') {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) invalid()
    } else if (prop.type === 'array') {
      if (!Array.isArray(value)) invalid()
    } else if (prop.type === 'object' ? !object(value) : typeof value !== prop.type) invalid()
  }
  try {
    const result = await run(api, tool.name, args)
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: object(result) ? result : { items: result } }
  } catch (error) {
    if (!(error instanceof Failure)) throw error
    return { isError: true, content: [{ type: 'text', text: error.message }] }
  }
}
