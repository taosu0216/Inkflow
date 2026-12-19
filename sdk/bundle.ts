import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { zipSync, type Unzipped } from 'fflate'
import { InkflowClient, RequestError, type Room } from './client.ts'
import { downloadBundle, packageFiles, packageLimits, readArchive, uploadBundle, validFile, validateFiles, versionOf } from './archive.ts'

const help = {
  usage: 'node sdk/bundle.ts COMMAND',
  commands: {
    'check DIR': '检查前端与源码，列出上传内容。',
    'pack DIR OUT.zip': '将已构建的作品和源码打成 ZIP。',
    'push DIR [TITLE]': '创建作品，或按上次保存的版本更新当前草稿。',
    'pull NEW_DIR [FROM_DIR]': '下载作品包并解压到新目录。也可设置 INKFLOW_INVITE_URL。',
    'publish DIR': '发布本地核对过的草稿。',
  },
  environment: {
    INKFLOW_ORIGIN: '服务地址。使用 HTTPS 或本机开发地址。',
    INKFLOW_CREATE_KEY: '工作区令牌或创建授权。',
    INKFLOW_PROJECT: '新作品所在的项目编号，留空使用当前项目。',
  },
}
const local = '.inkflow.local.json'
const env = process.env
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false })
function fail(message: string): never { throw new RequestError(400, message) }
function regular(path: string, limit = packageLimits.bytes) {
  const info = stat(path)
  if (!info?.isFile() || info.nlink !== 1 || info.size > limit) fail('文件不存在、过大或使用了链接。')
  return info
}

function collect(root: string) {
  const files: Unzipped = Object.create(null)
  let bytes = 0
  function add(name: string) {
    const path = join(root, name)
    if (stat(path)?.isDirectory()) {
      if (name !== 'dist' && name !== 'src' && !validFile(name)) fail('请移除不支持的目录。')
      for (const child of readdirSync(path).sort()) add(name + '/' + child)
      return
    }
    if (!validFile(name)) fail('请移除隐藏文件、密钥和不支持的文件。')
    bytes += regular(path).size
    if (bytes > packageLimits.bytes || Object.keys(files).length >= packageLimits.files)
      fail('作品解压后最多 12 MiB、256 个文件。')
    const data = readFileSync(path)
    if ([env.INKFLOW_CREATE_KEY, env.INKFLOW_INVITE_URL].some(secret => secret && data.includes(secret)) ||
      data.includes('-----BEGIN PRIVATE KEY-----')) fail('作品文件里包含私密授权，请移除后再打包。')
    files[name] = new Uint8Array(data)
  }

  if (!stat(root)?.isDirectory()) fail('请选择真实的作品目录。')
  for (const name of ['dist', 'src', ...packageFiles]) {
    if (stat(join(root, name))) add(name)
  }
  validateFiles(files)
  const zip = zipSync(files, { level: 6 })
  if (zip.byteLength > packageLimits.compressed) fail('作品包最大 4 MiB。')
  return { files, zip }
}

type Saved = Room & { origin: string; revision: number; title: string }

function workspaceKey() {
  const token = env.INKFLOW_CREATE_KEY
  if (!token?.startsWith('ink_')) fail('请设置工作区令牌 INKFLOW_CREATE_KEY。')
  return token
}

function origin() {
  return new InkflowClient(env.INKFLOW_ORIGIN || fail('请设置 INKFLOW_ORIGIN 服务地址。')).origin
}

function invitation() {
  const url = URL.parse(env.INKFLOW_INVITE_URL || '')
  const match = url?.pathname.match(/^\/room\/([\w-]+)\/?$/)
  if (!url || !match || url.username || url.password || url.origin !== origin())
    fail('请提供同一服务的邀请链接或本地目录。')
  const key = new URLSearchParams(url.hash.slice(1)).get('edit') || workspaceKey()
  if (!/^[\w-]+$/.test(key)) fail('邀请链接无效。')
  return { origin: url.origin, id: match[1], key }
}

function readState(dir: string): Saved {
  const file = join(dir, local)
  if (!stat(dir)?.isDirectory() || regular(file, 8192).mode & 0o077) fail('本地授权文件仅限本人读写。')
  const state = JSON.parse(readFileSync(file, 'utf8')) as Saved
  if (typeof state.origin !== 'string' || typeof state.title !== 'string' || typeof state.id !== 'string' ||
      !/^[\w-]+$/.test(state.id) || typeof state.key !== 'string' || !/^[\w-]*$/.test(state.key) ||
      !Number.isSafeInteger(state.revision) || state.revision < 1) fail('本地作品信息有误，请下载新副本。')
  const service = new InkflowClient(state.origin).origin
  if ((env.INKFLOW_ORIGIN || !state.key) && origin() !== service) fail('作品和当前服务地址不一致。')
  return { ...state, origin: service, key: state.key || workspaceKey() }
}

function writeState(dir: string, saved: Saved) {
  const path = join(dir, local)
  const tmp = path + '.' + crypto.randomUUID()
  const key = saved.key.startsWith('ink_') ? '' : saved.key
  writeFileSync(tmp, JSON.stringify({ ...saved, key }), { mode: 0o600, flag: 'wx' })
  renameSync(tmp, path)
}

async function pull(target: string, source?: string) {
  if (stat(target)) fail('目标目录已存在，请指定新目录。')
  const { origin, id, key } = source ? readState(source) : invitation()
  const client = new InkflowClient(origin)
  const room = { id, key }
  const { draft, revision } = await client.read(room)
  const files = readArchive(await downloadBundle(client, versionOf(draft), { room, source: true }))
  mkdirSync(target, { mode: 0o700 })
  writeFileSync(join(target, '.gitignore'), local + '*\n', { flag: 'wx' })
  for (const [name, bytes] of Object.entries(files)) {
    const file = join(target, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes, { flag: 'wx' })
  }
  writeState(target, { origin, id, key, revision, title: draft.title })
  return { id, revision, files: Object.keys(files) }
}

async function main(args: string[]) {
  const [cmd, input, option] = args
  if (!cmd || ['-h', '--help', 'help'].includes(cmd)) return help
  const acceptsOption = ['pack', 'push', 'pull'].includes(cmd)
  if (!input || args.length > 3 || (!acceptsOption && (args.length !== 2 || !['check', 'publish'].includes(cmd))))
    fail('请输入 help 查看命令。')
  const root = resolve(input)
  if (cmd === 'pull') return pull(root, option)
  const { files, zip } = collect(root)
  if (cmd === 'check' || cmd === 'pack') {
    if (cmd === 'pack') {
      if (!option || !/\.zip$/i.test(option) || stat(option)) fail('请指定新的 ZIP 文件名。')
      writeFileSync(option, zip, { flag: 'wx', mode: 0o600 })
    }
    return { files: Object.keys(files), bytes: zip.byteLength }
  }
  const saved = stat(join(root, local)) ? readState(root) : undefined
  const client = new InkflowClient(saved?.origin || origin())
  if (cmd === 'publish') {
    if (!saved) fail('请用 push 保存草稿。')
    const { draft, revision } = await client.read(saved)
    if (revision !== saved.revision) throw new RequestError(409, '其他人已保存新版本，请下载最新副本。')
    const remote = readArchive(await downloadBundle(client, versionOf(draft), { room: saved, source: true }))
    if (saved.title !== draft.title || !isDeepStrictEqual(files, remote)) fail('本地文件和草稿不同，请核对后用 push 保存。')
    await client.publish(saved, revision)
    return { id: saved.id, revision, publicUrl: client.publicUrl(saved.id) }
  }
  const authorization = saved?.key || env.INKFLOW_CREATE_KEY || fail('请设置 INKFLOW_CREATE_KEY 创建授权。')
  if (!authorization.startsWith('ink_')) {
    const ignore = join(root, '.gitignore')
    if (stat(ignore)) regular(ignore, 128 * 1024)
    if (!stat(ignore) || !readFileSync(ignore, 'utf8').split(/\r?\n/).includes(local + '*'))
      fail('请将 .inkflow.local.json* 加入作品目录的 .gitignore，避免分享本地授权。')
  }
  const title = (option || saved?.title || basename(root)).trim()
  const result = await uploadBundle(client, zip, saved ? { title, room: saved, revision: saved.revision } : {
    title, grant: authorization, project: env.INKFLOW_PROJECT,
  })
  const id = result.id || saved?.id
  const key = result.key || saved?.key || workspaceKey()
  if (!id || !Number.isSafeInteger(result.revision)) fail('服务未返回作品编号或版本。')
  writeState(root, { id, key, revision: result.revision, title, origin: client.origin })
  return { id, revision: result.revision, created: !saved, roomUrl: client.origin + '/room/' + id }
}

try {
  console.log(JSON.stringify({ ok: true, ...await main(process.argv.slice(2)) }))
} catch (error) {
  const result = error instanceof RequestError ? { message: error.message, status: error.status }
    : { message: '操作失败，请检查目录、服务地址和网络连接。' }
  console.error(JSON.stringify({ ok: false, ...result }))
  process.exitCode = 1
}
