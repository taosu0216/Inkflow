import { unzipSync, type Unzipped } from 'fflate'
import { RequestError } from './errors.ts'
import { publishableSegment,validateProject } from './domain.ts'

export const packageFiles = ['server.js', 'inkflow.json', 'package.json', 'README.md', 'index.html',
  'tsconfig.json', 'vite.config.ts', 'vite.config.js']
export const packageLimits = { compressed: 4 * 1024 * 1024, bytes: 12 * 1024 * 1024, files: 256 }

export function validFile(name: string) {
  const parts = name.split('/')
  return (packageFiles.includes(name) || name.startsWith('dist/') || name.startsWith('src/')) &&
    name.length <= 256 && parts.every(part => /^[\p{L}\p{N}_.@() +~-]+$/u.test(part) && publishableSegment(part))
}

export function validateFiles(files: Unzipped) {
  const entries = Object.entries(files)
  if (!files['dist/index.html']?.length) throw new RequestError(400, 'ZIP 需要包含 dist/index.html。')
  if (entries.length > packageLimits.files || entries.reduce((n, [, data]) => n + data.byteLength, 0) > packageLimits.bytes)
    throw new RequestError(413, '解压后最多 12 MiB、256 个文件。')
  if (files['server.js']?.byteLength > 1024 * 1024) throw new RequestError(413, 'server.js 最大 1 MiB。')
  const refused = entries.filter(([name]) => !validFile(name)).map(([name]) => name)
  if (refused.length) throw new RequestError(400, '请移除这些文件：' + refused.slice(0, 5).join('、') +
    '。前端放 dist/，源码放 src/，根目录只收 package.json、README.md、index.html、tsconfig.json、vite.config、inkflow.json 和 server.js。')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let declaration: string | undefined
  try {
    if (files['server.js']) decoder.decode(files['server.js'])
    if (files['inkflow.json']) declaration = decoder.decode(files['inkflow.json'])
  } catch {
    throw new RequestError(400, '请用 UTF-8 保存 server.js 和 inkflow.json。')
  }
  if (declaration !== undefined) {
    const errors = validateProject({ title: 'app', kind: 'html',
      files: { 'index.html': '', 'inkflow.json': declaration } })
    if (errors.length) throw new RequestError(400, '请检查 inkflow.json 的数据权限和外部服务。')
  }
}

/** Check paths and inflated sizes before fflate allocates the output files. */
export function readArchive(data: Uint8Array, frontendOnly = false): Unzipped {
  // The host may store the public dist-only ZIP without compression.
  const limit = frontendOnly ? packageLimits.bytes + 256 * 1024 : packageLimits.compressed
  if (data.byteLength > limit) throw new RequestError(413, frontendOnly ? '前端文件超出大小限制。' : 'ZIP 文件最大 4 MiB。')
  const names = new Set<string>()
  let bytes = 0
  try {
    const files = unzipSync(data, { filter(info) {
      if (info.name.endsWith('/') && !info.originalSize) return false
      const name = info.name.toLowerCase()
      if (!validFile(info.name) || names.has(name) || (info.attrs >>> 28) === 10)
        throw new RequestError(400, '请移除隐藏文件、密钥、链接和重复文件名。')
      names.add(name)
      bytes += info.compression === 0 ? Math.max(info.size, info.originalSize) : info.originalSize
      if (!Number.isSafeInteger(bytes) || bytes > packageLimits.bytes || names.size > packageLimits.files)
        throw new RequestError(413, '解压后最多 12 MiB、256 个文件。')
      return !frontendOnly || info.name.startsWith('dist/')
    } })
    validateFiles(files)
    return files
  } catch (error) {
    if (error instanceof RequestError) throw error
    throw new RequestError(400, '无法读取 ZIP，请检查文件是否完整。')
  }
}
