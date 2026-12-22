import { deletedWork } from './errors'
export const json = (value: unknown, status = 200, headers?: HeadersInit) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
export const forbidden = () => json({ error: 'forbidden' }, 403)
export const missing = () => json({ error: 'not_found' }, 404)
/** A deleted work says so at every door, for as long as it can still be restored. */
export const gone = () => json({ error: 'deleted', message: deletedWork }, 410)
/** Say what to change. Pass only text written for authors, never an unexpected exception. */
export const invalid = (message?: string) => json({ error: 'invalid_command', message }, 400)
export const conflict = (revision?: number) => json({ error: 'conflict', revision }, 409)
export const tooLarge = () => json({ error: 'limit_exceeded' }, 413)
export const unavailable = () => json({ error: 'unavailable' }, 503)
export const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z][a-zA-Z0-9._-]{0,63}$/.test(value) && !Object.hasOwn(Object.prototype, value)
export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
export function label(value: unknown, limit=60) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit
    && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : undefined
}
export async function payload(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null)
  return object(body) ? body : {}
}
export async function readBytes(body: ReadableStream<Uint8Array> | null, limit: number) {
  if (!body) return new Uint8Array()
  const reader = body.getReader(), chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const {done, value} = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > limit) { void reader.cancel().catch(() => {}); return null }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let cursor = 0
  for (const chunk of chunks) { bytes.set(chunk, cursor); cursor += chunk.length }
  return bytes
}
export function encode(value: Uint8Array) {
  let raw = ''
  for (let n = 0; n < value.length; n += 8192) raw += String.fromCharCode(...value.subarray(n, n+8192))
  return btoa(raw)
}
export function randomCode() {
  return encode(crypto.getRandomValues(new Uint8Array(32))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
}
export async function digest(code: string) {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))))
}
