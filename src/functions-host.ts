import { identifier, invalid, json, object, readBytes, tooLarge } from './http'

export type RunFunction = (args: {
  version: string
  code: string
  path: string
  input: unknown
  data: (command: unknown) => Promise<Response>
  actor?: () => Promise<unknown>
  call: (name: string, input: unknown) => Promise<Response>
}) => Promise<Response>

export const maxCalls = 16
const maxOutput = 1024 * 1024
const maxInput = 128 * 1024
const encoder = new TextEncoder()
const failed = () => json({ error: 'function_error', message: '请检查服务端代码和返回的 JSON。' }, 502)
const errors: Record<number, string> = {
  400: 'invalid_command', 401:'oauth_required', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'limit_exceeded',
  429: 'limit_exceeded', 502: 'provider_error', 503: 'unavailable', 504: 'timeout',
}

export function denied(status: number) {
  return JSON.stringify({ error: errors[status] ?? 'unavailable', status: errors[status] ? status : 503 })
}

export type Invoke = (operation: string, raw: string) => Promise<string>

function callbacks({ data, call, actor }: Parameters<RunFunction>[0]) {
  let remaining = maxCalls
  const invoke: Invoke = async (operation, raw) => {
    if (remaining-- <= 0) return denied(429)
    if (typeof raw !== 'string' || raw.length > maxInput || encoder.encode(raw).length > maxInput) return denied(413)
    try {
      const args: unknown = JSON.parse(raw)
      if (!object(args)) return denied(400)
      let result: Response
      if (operation === 'call' && identifier(args.name)) result = await call(args.name, args.input)
      else if(operation==='actor'&&actor) result=json(await actor())
      else if(operation==='data'&&args.op==='batch') result=await data({op:'batch',commands:args.commands})
      else if (operation === 'data' && identifier(args.collection) &&
          (args.op === 'list' || args.op === 'put' || args.op === 'remove')) {
        const { op, collection, key, value, ifVersion } = args
        result = await data({ op, collection, key, value, ifVersion })
      } else return denied(400)
      if (!result.ok) {
        void result.body?.cancel().catch(() => {})
        return denied(result.status)
      }
      const bytes = await readBytes(result.body, maxOutput)
      if (!bytes) return denied(413)
      return JSON.stringify({ value: JSON.parse(new TextDecoder().decode(bytes)) })
    } catch {
      return denied(503)
    }
  }
  return { invoke, close() { remaining = 0 } }
}

export class RuntimeLimit extends Error {}

type Isolate = (args: {
  code: string; path: string; body: string; invoke: Invoke; deadline: Promise<never>
}) => Promise<Response>

async function clean(result: Response) {
  if (!(result instanceof Response) || result.status < 200 || (result.status >= 300 && result.status < 400)) return failed()
  const bytes = await readBytes(result.body, maxOutput)
  if (!bytes) return tooLarge()
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  return json(value, result.status)
}

export function isolate(execute: Isolate): RunFunction {
  return async args => {
    const { code, path, input } = args
    if (!path.startsWith('/') || path.startsWith('//') || /[\\#\s\x00-\x1f]/.test(path) || path.length > 1024) return invalid()
    const body = JSON.stringify(input ?? null)
    if (encoder.encode(body).length > maxInput || encoder.encode(code).length > maxOutput) return tooLarge()
    const host = callbacks(args)
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new RuntimeLimit()), 12000)
    })
    try {
      const task = execute({ code, path, body, invoke: host.invoke, deadline }).then(clean)
      return await Promise.race([task, deadline])
    } catch (error) {
      return error instanceof RuntimeLimit ? json({ error: 'timeout' }, 504) : failed()
    } finally {
      clearTimeout(timer)
      host.close()
    }
  }
}

// Both engines evaluate this adapter inside the guest. No authored source enters the host runtime.
export const guestFetch = `
async function run(app, path, body, send) {
  class CommandError extends Error {
    constructor({ error, status }) { super(error); this.code = error; this.status = status }
  }
  async function invoke(operation, payload) {
    const result = JSON.parse(await send(operation, JSON.stringify(payload)))
    if (result.error) throw new CommandError(result)
    return result.value
  }
  const data = {
    batch: commands => invoke('data', { op: 'batch', commands }),
    list: collection => invoke('data', { op: 'list', collection }),
    put: (collection, key, value, ifVersion) => invoke('data', { op: 'put', collection, key, value, ifVersion }),
    remove: (collection, key, ifVersion) => invoke('data', { op: 'remove', collection, key, ifVersion }),
  }
  const call = (name, input) => invoke('call', { name, input })
  const request = new Request('https://artifact.internal' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
  })
  try {
    return await app.fetch(request, { inkflow: { data, call, actor: () => invoke('actor', {}) } })
  } catch (error) {
    if (error instanceof CommandError) return Response.json({ error: error.code }, { status: error.status })
    return Response.json({ error: 'function_error', message: '作品的服务端代码运行失败。' }, { status: 502 })
  }
}
`
