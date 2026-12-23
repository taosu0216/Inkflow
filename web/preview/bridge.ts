import type { Manifest, Room } from '../../src/domain'
import { createMemoryStore, type Row } from '../../src/records'
import { parseUrl } from '../../src/address'
import { isReference } from '../../src/review'

function viewerFor(id: string) {
  const key = 'inkflow:viewer:' + id
  const fresh = crypto.randomUUID()
  try {
    const existing = localStorage.getItem(key)
    if (existing) return existing
    localStorage.setItem(key, fresh)
  } catch { /* The current view still works without persistent storage. */ }
  return fresh
}

const messages: Record<string, string> = {
  conflict: '内容已更新，请重新读取。',
  forbidden: '作品未授权这项操作。',
  oauth_required:'请在空间的连接器中重新授权。',
  invalid_command: '请检查操作名称和输入。',
  limit_exceeded: '已达到使用上限。',
  not_found: '没有找到对应数据。',
  unavailable: '服务暂时不可用，请重试。',
  timeout: '请求超时，请重试。',
  provider_error: '外部服务未能完成这项操作。',
  runtime_unavailable: '此服务尚未开启云函数。',
}

function failure(code: string) {
  return Object.assign(Error(messages[code] ?? messages.unavailable), { code })
}

async function request<T = unknown>(path: string, data: unknown, session?: Room | true): Promise<T> {
  const body = JSON.stringify(data)
  const headers = new Headers({'Content-Type':'application/json'})
  if(session && session!==true && session.key) headers.set('Authorization','Bearer '+session.key)
  const response = await fetch(path, {
    credentials: session?'same-origin':'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
    method: 'POST', headers, body,
  })
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { error?: unknown } | null
    if (typeof result?.error === 'string' && /^[a-z_]{1,50}$/.test(result.error)) throw failure(result.error)
    const byStatus: Record<number, string> = {
      400: 'invalid_command', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'limit_exceeded', 429: 'limit_exceeded',
    }
    throw failure(byStatus[response.status] ?? 'unavailable')
  }
  return response.json() as Promise<T>
}

/** Values a reviewer settles on inside a page. Absent on a published page, where controls still work but record nothing. */
export type Settled={get(name:string):Promise<unknown>;set(name:string,value:unknown):Promise<unknown>}
export type Place={selector:string;text:string;x:number;y:number;quote?:string}
type Host = {room?:Room; onPage?:(path:string)=>void; review?:(request:URL|File)=>void; values?:()=>Settled|undefined; focused?:()=>boolean; inspected?:(message:unknown)=>void}

function exportFile(name:string, content:unknown) {
  if(!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()-]{0,100}\.(?:csv|tsv|json|txt|md|ics|png|jpe?g|webp|pdf)$/iu.test(name))
    throw failure('invalid_command')
  if(typeof content!=='string'&&!(content instanceof Blob)&&!(content instanceof Uint8Array&&content.buffer instanceof ArrayBuffer))
    throw failure('invalid_command')
  // Send bytes to the browser as a download, never as an executable page in the host origin.
  const file=new File([content as BlobPart],name,{type:'application/octet-stream'})
  if(file.size>4*1024*1024)throw failure('limit_exceeded')
  return file
}

export function createBridge(access: Manifest, publishedId: string | undefined, changed: (name: string) => void, host?:Host) {
  const room=publishedId?undefined:host?.room
  const base = publishedId ? '/api/p/' + encodeURIComponent(publishedId) : room?'/api/rooms/'+encodeURIComponent(room.id):'/api/preview'
  const local = publishedId||room ? null : createMemoryStore()
  let viewer: string | undefined
  const subscriptions = new Set<string>()
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let delay = 1000

  function connect() {
    if (local || !subscriptions.size || socket || retry) return
    const url = new URL(base + '/changes', location.origin)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = room ? new WebSocket(url,room.key?['inkflow','edit.'+room.key]:['inkflow']) : new WebSocket(url)
    socket = ws
    ws.onopen = () => {
      delay = 1000
      subscriptions.forEach(name => changed(name))
    }
    ws.onmessage = event => {
      try {
        const { collection } = JSON.parse(event.data)
        if (subscriptions.has(collection)) changed(collection)
      } catch { /* Only complete collection notifications are actionable. */ }
    }
    ws.onclose = () => {
      socket = undefined
      retry = setTimeout(() => { retry = undefined; connect() }, delay)
      delay = Math.min(delay * 2, 30000)
    }
  }

  function close() {
    subscriptions.clear()
    clearTimeout(retry)
    retry = undefined
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = null
      socket.close()
      socket = undefined
    }
  }

  // A slider reports every step, and a script could report without end. One write at a time, with a pause,
  // and only the newest value of each name waits.
  const waiting = new Map<string, {value:unknown; done:(saved:unknown)=>void}>()
  let writing = false
  async function write(values: Settled) {
    writing = true
    for (const [name, {value, done}] of waiting) {
      waiting.delete(name)
      done(await values.set(name, value).catch(() => false))
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    writing = false
  }
  function settle(values: Settled, name: string, value: unknown) {
    return new Promise(done => {
      waiting.get(name)?.done(true)
      waiting.set(name, {value, done})
      if (!writing) void write(values)
    })
  }

  async function run(method: string, args: unknown[]) {
    if (!Array.isArray(args)) throw failure('invalid_command')
    if (method === 'exitPresentation' && !publishedId) {
      window.dispatchEvent(new Event('inkflow:exit-presentation'))
      return
    }
    if (method === 'commandPanel') {
      // Only while the keyboard is in this page.
      if (host?.focused?.()) window.dispatchEvent(new Event('inkflow:palette'))
      return
    }
    const allowed=(name:unknown):name is string=>typeof name==='string'&&
      Object.hasOwn(access.collections,name)&&access.collections[name]!=='server'
    if(method==='actor') {
      if(local) return {id:'local',role:'visitor',member:false,mode:'preview'}
      viewer ??= viewerFor(publishedId || 'draft-'+room!.id)
      return request(base+'/actor',{viewer},room || true)
    }
    if(method==='batch') {
      const [commands]=args
      if(!Array.isArray(commands)) throw failure('invalid_command')
      if(!commands.every(command=>allowed(command?.collection))) throw failure('forbidden')
      viewer ??= local?crypto.randomUUID():viewerFor(publishedId || 'draft-'+room!.id)
      const rows=local?local.batch(access,viewer,commands).rows
        :await request<Array<Row|null>>(base+'/data',{viewer,command:{op:'batch',commands}},room)
      for(const collection of new Set<string>(commands.map(command=>command.collection))) {
        if(subscriptions.has(collection)) changed(collection)
      }
      return rows
    }
    if (typeof args[0] !== 'string') throw failure('invalid_command')
    if (method==='value'||method==='settle') {
      const values=host?.values?.()
      if(!isReference(args[0])) throw failure('invalid_command')
      if(method==='value') return await values?.get(args[0])??null
      if(!values) return null
      // A value is recorded in the visitor's name, so the visitor must just have done something, and done it in this page.
      // A page that left its injected script behind still cannot use a click made elsewhere.
      if(!navigator.userActivation?.isActive||host?.focused?.()===false) return false
      return await settle(values,args[0],args[1]??null)??null
    }
    if((method==='link'||method==='download')&&host?.review) {
      if(!navigator.userActivation?.isActive)throw failure('forbidden')
      if(method==='download')return host.review(exportFile(args[0],args[1]))
      const url=args[0].length<=2048&&parseUrl(args[0])
      if(!url||url.protocol!=='https:'||url.username||url.password)throw failure('invalid_command')
      return host.review(url)
    }
    if (method==='page' && host?.onPage && args[0].length<1024) return host.onPage(args[0])
    if (method === 'call') {
      const [name, input] = args
      if (!access.connections.includes(name)) throw failure('forbidden')
      return request(base + '/invoke', { name, input },room || (host && publishedId ? true:undefined))
    }
    if (method === 'run') {
      if(local) throw failure('runtime_unavailable')
      const [path,input]=args
      viewer ??= viewerFor(publishedId || 'draft-'+room!.id)
      return request(base+'/run',{viewer,path,input},room || true)
    }
    const [collection, key] = args
    if (!allowed(collection)) throw failure('forbidden')
    if (method === 'subscribe') {
      subscriptions.add(collection)
      connect()
      return
    }
    if (method === 'unsubscribe') {
      subscriptions.delete(collection)
      if (!subscriptions.size) close()
      return
    }
    if (method !== 'list' && method !== 'put' && method !== 'remove') throw failure('invalid_command')
    const command = method === 'list' ? { op: method, collection }
      : method === 'put' ? { op: method, collection, key, value: args[2], ifVersion: args[3] }
      : { op: method, collection, key, ifVersion: args[2] }
    viewer ??= publishedId ? viewerFor(publishedId) : room ? viewerFor('draft-'+room.id) : crypto.randomUUID()
    const rows = local ? local(access, viewer, command) : await request<Row[]>(base + '/data', { viewer, command },room)
    if (method !== 'list' && subscriptions.has(collection)) changed(collection)
    return rows.map(({ id, key, value, version, mine }) => ({ id, key, value, version, mine }))
  }
  return { run, close }
}

// Transfer one private port directly to this frame. No global message listener.
export function attachBridge(target: Window, access: Manifest, publishedId: string|undefined, host:Host,
  onPlaces?:(places:[string,{x:number;y:number;top?:number;bottom?:number;hidden:boolean}|null][])=>void, onSelected?:(words:unknown)=>void) {
  const { port1, port2 } = new MessageChannel()
  // The focused element here is the frame itself while the person is working inside it.
  const focused = () => (document.activeElement as HTMLIFrameElement | null)?.contentWindow === target
  const bridge = createBridge(access, publishedId, collection => port1.postMessage({ collection }),{...host,focused})
  let pending = 0, questions = 0
  const captures = new Map<number,(place:Place|null)=>void>()
  port1.onmessage = async ({ data }) => {
    if (Array.isArray(data?.places)) { onPlaces?.(data.places); return }
    if (data?.selected !== undefined) { onSelected?.(data.selected); return }
    if (data?.inspected) { host.inspected?.(data.inspected); return }
    if (data?.captured !== undefined) { captures.get(data.captured)?.(data.value); captures.delete(data.captured); return }
    if (!Number.isSafeInteger(data?.id)) return
    const { id, method, args } = data
    pending++
    try {
      if (pending > 16) throw failure('limit_exceeded')
      port1.postMessage({ id, value: await bridge.run(method, args) })
    } catch (error) {
      const err = error as { code?: string; name?: string }
      const code = typeof err.code === 'string' ? err.code
        : err.name === 'TimeoutError' ? 'timeout' : 'unavailable'
      port1.postMessage({ id, code, error: failure(code).message })
    } finally { pending-- }
  }
  target.postMessage('inkflow:ready', '*', [port2])
  return {
    close() { port1.close(); bridge.close(); captures.forEach(done => done(null)) },
    capture(x:number,y:number) {
      const id=++questions
      return new Promise<Place|null>(resolve=>{
        captures.set(id,resolve)
        // A page that never answers must not block the comment.
        setTimeout(()=>{ if(captures.delete(id)) resolve(null) },800)
        port1.postMessage({place:{capture:{id,x,y}}})
      })
    },
    watch(items:({key:string}&Place)[]) { port1.postMessage({place:{watch:items}}) },
    /** Asks to hear of words chosen in the page, or lets go of them. */
    select(on:boolean) { port1.postMessage({place:{select:on}}) },
    shade(keys:string[],active:string) { port1.postMessage({place:{shade:{keys,active}}}) },
    reveal(item:{key:string}&Place) { port1.postMessage({place:{reveal:item}}) },
    inspect(message:object) { port1.postMessage({inspect:message}) },
  }
}
