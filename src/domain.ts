export type Project = {
  title: string
  kind: 'html' | 'markdown' | 'react' | 'document' | 'board' | 'bundle'
  files: Record<string, string>
}
/** `publishedRevision` is the revision readers see, so a page can tell whether the draft has moved on. */
export type Snapshot = { draft: Project; revision: number; published: Project | null; publishedRevision?: number | null }

/** What readers can see now, in words. An assistant that is not told keeps writing private things into a work it believes is closed. */
export const standing = (publishedRevision: number | null | undefined, revision: number) => publishedRevision === undefined ? {} : publishedRevision === null ? { published: false }
  : { published: true, publishedRevision, readers: '公开着，有链接的人都能打开，' + (publishedRevision === revision ? '看到的就是这一版。' : '看到的是第 ' + publishedRevision + ' 版。') }
export type Room = { id: string; key: string }

export const entry = {
  html: 'index.html', markdown: 'index.md', react: 'main.tsx', document: 'document.json',
  board: 'board.json', bundle: 'inkflow.bundle.json',
} as const

/** Both plain projects and ZIPs can reach readers. Keep local credentials out of either format. */
export function publishableSegment(part:string) {
  return !!part&&!part.startsWith('.')&&!/^(?:__proto__|node_modules|id_rsa|id_ed25519|credentials|secrets?)(?:\.|$)|\.(?:pem|key|p12|pfx)$/i.test(part)
}

export function sourcePathIssue(name:string) {
  const parts=name.split('/')
  if(name.length>128||parts.some(part=>!/^[\w.-]+$/.test(part)||part==='.'||part==='..'))return 'invalid'
  if(parts.some(part=>!publishableSegment(part)))return 'private'
}

export function parseProject(input: unknown): Project | null {
  if (!input || typeof input !== 'object') return null
  const { title, kind, files } = input as Partial<Project>
  if (typeof title !== 'string' || !title.trim() || title.length > 120 ||
      !kind || typeof kind !== 'string' || !Object.hasOwn(entry, kind) ||
      !files || typeof files !== 'object' || Array.isArray(files) ||
      !Object.hasOwn(files, entry[kind]) || Object.keys(files).length > 32) return null
  for (const [name, value] of Object.entries(files)) {
    if (typeof value !== 'string' || sourcePathIssue(name)) return null
  }
  if (kind === 'bundle') {
    try {
      const metadata = JSON.parse(files[entry.bundle])
      if (typeof metadata?.id !== 'string' || !/^[a-f0-9-]{36}$/.test(metadata.id) ||
          Object.keys(files).some(name => name !== entry.bundle && name !== 'inkflow.json')) return null
    } catch { return null }
  }
  const project = { title, kind, files }
  const maxKiB = kind === 'document' || kind === 'board' ? 768 : 96
  return new TextEncoder().encode(JSON.stringify(project)).length <= maxKiB * 1024 ? project : null
}

/** Explain why parseProject or its permission declaration refused the input. */
export function projectProblem(input: unknown): string | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return '请提供 {title, kind, files}。'
  const { title, kind, files } = input as Partial<Project>
  if (typeof title !== 'string' || !title.trim() || title.length > 120) return 'title 需为 1 至 120 个字。'
  if (typeof kind !== 'string' || !Object.hasOwn(entry, kind)) return 'kind 可用 ' + Object.keys(entry).join('、') + '。'
  if (!files || typeof files !== 'object' || Array.isArray(files)) return 'files 请写成 {"文件名":"内容"}。'
  const names = Object.keys(files)
  if (!names.includes(entry[kind])) return kind === 'document' || kind === 'board'
    ? '新建文档和白板请用 compose 接口，提交 blocks 或 shapes。' : kind + ' 作品的入口文件是 ' + entry[kind] + '，请加入 files。'
  if (names.length > 32) return '最多 32 个文件，现在有 ' + names.length + ' 个。文件较多时请上传 ZIP 作品包。'
  for (const [name, value] of Object.entries(files)) {
    const issue = sourcePathIssue(name)
    if (issue) return '文件名 ' + JSON.stringify(name.slice(0, 80)) + (issue === 'private' ? ' 像是密钥或隐藏文件，请移除。' : ' 无效。请用字母、数字、点、下划线、横线和 / 。')
    if (typeof value !== 'string') return '文件 ' + name + ' 的内容需要是文字。图片请写成 data 地址，或上传 ZIP 作品包。'
  }
  if (parseProject(input)) return parseManifest(input as Project) ? undefined
    : 'inkflow.json 无效。格式为 {"collections":{"名称":"private|public|shared|server"},"connections":["名称"]}，名称以小写字母开头。'
  const size = new TextEncoder().encode(JSON.stringify({ title, kind, files })).length
  return '内容共 ' + Math.ceil(size / 1024) + ' KiB，上限 ' + (kind === 'document' || kind === 'board' ? 768 : 96) + ' KiB。文件较大时请上传 ZIP 作品包。'
}

export function save(state: Snapshot, revision: number, draft: Project): Snapshot | null {
  return state.revision === revision ? { ...state, revision: revision + 1, draft } : null
}

export function publish(state: Snapshot, revision: number): Snapshot | null {
  return state.revision === revision ? { ...state, published: state.draft } : null
}

export type Scope = 'private' | 'public' | 'shared' | 'server'
export type Manifest = { collections: Record<string, Scope>; connections: string[]; serverConnections?:string[] }

const identifier = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-z][a-zA-Z0-9._-]{0,63}$/.test(s) && !Object.hasOwn(Object.prototype, s)

function parseManifest(project: Project): Manifest | null {
  const raw = project.files['inkflow.json']
  if (raw === undefined) return {collections: {}, connections: []}
  try {
    const spec = JSON.parse(raw)
    if (typeof spec !== 'object' || !spec || Array.isArray(spec) ||
        Object.keys(spec).some(k => !['collections','connections','serverConnections'].includes(k))) return null
    const { collections = {}, connections = [],serverConnections=[] } = spec
    if (!collections || typeof collections !== 'object' || Array.isArray(collections) ||
        Object.keys(collections).length > 16 ||
        !Object.entries(collections).every(([k,v])=>identifier(k) && (v==='private'||v==='public'||v==='shared'||v==='server')) ||
        !Array.isArray(connections)||!Array.isArray(serverConnections)) return null
    const names=[...connections,...serverConnections]
    if(names.length>16||!names.every(identifier)||new Set(names).size!==names.length) return null
    return {collections, connections,...(serverConnections.length?{serverConnections}:{})}
  } catch {
    return null
  }
}

// The editor may render a partially typed declaration. Incomplete files grant no capabilities.
export function manifest(project: Project): Manifest {
  return parseManifest(project) ?? {collections:{},connections:[]}
}

export function capabilities(project: Project) {
  const {collections,connections,serverConnections=[]} = manifest(project)
  return {records: Object.keys(collections).length > 0, connections:[...connections,...serverConnections]}
}

export function validateProject(project: Project): string[] {
  if (!parseProject(project)) return ['请检查入口、文件名和标题。作品最多 32 个文件，合计 96 KiB。']
  if (!parseManifest(project)) return ['inkflow.json 权限声明无效。请检查集合名称、访问方式和连接器名称。']
  return []
}
