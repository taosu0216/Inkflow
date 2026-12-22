import { parseProject } from './domain'
import { forbidden, invalid, json, missing, unavailable } from './http'
import { nativeAssets } from './native'
import { pictureType } from './picture'
import type { RequestScope } from './services'

export const assetLimits = { bytes: 4 * 1024 * 1024, files: 300, total: 100 * 1024 * 1024 }
const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

/** Pictures are stored by their contents, so a copied work keeps showing them. Knowing an address still needs access to a work that shows it. */
export async function assets(scope: RequestScope, child: string | undefined, bytes: Uint8Array): Promise<Response> {
  const { req, services, reader, id } = scope, { storage } = services
  if (!storage) return unavailable()
  if (req.method === 'POST' && !child && !reader) {
    const state = await scope.meta()
    if (!state?.canEdit) return forbidden()
    const type = pictureType(bytes)
    if (!type) return invalid('请上传 PNG、JPEG、WebP 或 GIF 图片，最大 4 MiB。')
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), byte => byte.toString(16).padStart(2, '0')).join('')
    const headers = new Headers(scope.headers)
    headers.set('x-inkflow-internal', '1')
    headers.set('Content-Type', 'application/json')
    const counted = await services.rooms.dispatch(id, 'asset', new Request(new URL('/api/rooms/' + id + '/asset', req.url),
      { method: 'POST', headers, body: JSON.stringify({ hash, bytes: bytes.byteLength }) }))
    if (!counted.ok) return counted
    await storage.put('assets/' + hash + '.' + type, bytes)
    return json({ src: 'asset:' + hash + '.' + type, bytes: bytes.byteLength }, 201)
  }
  const wanted = /^([a-f0-9]{64})-(png|jpg|webp|gif)$/.exec(child ?? '')
  if (req.method !== 'GET' || !wanted) return missing()
  const name = wanted[1] + '.' + wanted[2]
  if (reader) {
    const response = await services.rooms.dispatch(id, 'read', new Request(new URL('/api/p/' + id, req.url), { headers: scope.headers }))
    const project = response.ok ? parseProject(await response.json().catch(() => null)) : null
    if (!project || !nativeAssets(project).has(name)) return missing()
  } else if (!(await scope.meta())?.canRead) return forbidden()
  const file = await storage.get('assets/' + name)
  if (!file) return missing()
  return new Response(file, { headers: { 'Content-Type': types[wanted[2]], 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox" } })
}
