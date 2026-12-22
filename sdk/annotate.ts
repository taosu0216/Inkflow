import { spawn } from 'node:child_process'
import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http'
import { connect } from 'node:net'
import { SourceMap } from 'node:module'
import type { InkflowClient, Room } from './client.ts'

/** Runs inside the page being reviewed. It is sent as text, so it may use nothing from this module. */
function overlay() {
  type Fiber = { type?: any; return?: Fiber; _debugStack?: { stack?: string }; _debugSource?: { fileName: string; lineNumber: number }; _debugOwner?: Fiber }
  const host = document.createElement('inkflow-notes'), root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = `<style>:host{all:initial}*{box-sizing:border-box;font:14px/1.5 system-ui,"PingFang SC",sans-serif}button{border:0;border-radius:9px;padding:8px 14px;background:#1a1b1e;color:#fff;cursor:pointer}button.q{background:#eeeff1;color:#1a1b1e}
    .bar{position:fixed;z-index:2147483646;right:18px;bottom:18px;display:flex;gap:8px;padding:6px;border-radius:14px;background:#fff;box-shadow:0 2px 6px #0002,0 12px 34px #0003}.bar span{align-self:center;padding:0 6px;color:#55585e}.bar span:empty{display:none}
    .mark{position:fixed;z-index:2147483644;pointer-events:none;border:2px solid #2f6db3;border-radius:4px;background:#2f6db31c}.pin{position:fixed;z-index:2147483645;width:26px;height:26px;padding:0;border-radius:50% 50% 50% 4px;background:#c23b22;transform:translate(-2px,-26px)}
    .card{position:fixed;z-index:2147483647;width:310px;max-height:60vh;overflow:auto;padding:12px;border-radius:13px;background:#fff;color:#303236;box-shadow:0 2px 6px #0002,0 12px 34px #0004}.card p{margin:0 0 8px;white-space:pre-wrap;overflow-wrap:anywhere}.card small{color:#6d7076;font-size:12px}textarea{width:100%;min-height:74px;margin:8px 0;padding:8px 10px;border:1px solid #d5d7db;border-radius:9px;resize:vertical}[role=alert]{color:#b92627}</style>`
  document.documentElement.appendChild(host)
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}, parent: Node = root): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag)
    Object.assign(node, props)
    parent.appendChild(node)
    return node
  }
  const call = async (method: string, body?: object) => {
    const response = await fetch('/__inkflow/comments', { method, headers: { 'X-Inkflow-Preview': '1', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
    const result = await response.json() as any
    if (!response.ok) throw Error(result.message)
    return result
  }
  const words = (node: Element) => ((node as HTMLElement).innerText || node.getAttribute('aria-label') || node.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 60)
  function path(node: Element) {
    const parts: string[] = []
    for (let at: Element | null = node; at && at !== document.body && at !== document.documentElement; at = at.parentElement) {
      if (at.id && document.querySelectorAll('#' + CSS.escape(at.id)).length === 1) { parts.unshift('#' + CSS.escape(at.id)); break }
      const same = at.parentElement ? [...at.parentElement.children].filter(item => item.localName === at!.localName) : [at]
      parts.unshift(CSS.escape(at.localName) + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(at) + 1) + ')' : ''))
    }
    return parts.join('>') || 'body'
  }
  /** React keeps where each element was written while developing. Other pages have only the element. */
  function origin(node: Element) {
    let from: Element | null = node, key: string | undefined
    while (from && !(key = Object.keys(from).find(name => name.startsWith('__reactFiber$')))) from = from.parentElement
    if (!from || !key) return {}
    const names: string[] = []
    let fiber: Fiber | undefined = (from as any)[key], place: object | undefined
    for (let depth = 0; fiber && depth < 60; fiber = fiber.return, depth++) {
      const name = typeof fiber.type === 'function' ? fiber.type.displayName || fiber.type.name : ''
      if (name && names.length < 4) names.push(name)
      if (place) continue
      if (fiber._debugSource) place = { file: fiber._debugSource.fileName, line: fiber._debugSource.lineNumber }
      else for (const line of fiber._debugStack?.stack?.split('\n').slice(1) ?? []) {
        const frame = /(https?:\/\/[^\s)]+):(\d+):(\d+)\)?$/.exec(line)
        if (!frame || /node_modules|\/@react-refresh|react-dom|react_jsx/.test(frame[1])) continue
        place = { url: frame[1], line: +frame[2], column: +frame[3] }
        break
      }
    }
    return { components: names, place }
  }

  let picking = false, comments: any[] = [], card: HTMLElement | undefined
  const mark = make('div', { className: 'mark', hidden: true }), pins = make('div')
  const bar = make('div', { className: 'bar' }), status = make('span', {}, bar), button = make('button', { textContent: '评论页面' }, bar)
  const place = (box: DOMRect, node: HTMLElement) => {
    node.style.left = Math.max(8, Math.min(innerWidth - 318, box.left)) + 'px'
    node.style.top = Math.max(8, Math.min(innerHeight - 230, box.bottom + 8)) + 'px'
  }
  const close = () => { card?.remove(); card = undefined; mark.hidden = true }
  function outline(node: Element) {
    const box = node.getBoundingClientRect()
    mark.hidden = false
    Object.assign(mark.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' })
    return box
  }
  function pick(on: boolean) {
    picking = on
    button.textContent = on ? '取消' : '评论页面'
    status.textContent = on ? '点一下要评论的地方' : ''
    if (!on && !card) mark.hidden = true
  }
  button.onclick = () => { close(); pick(!picking) }
  function draw() {
    pins.replaceChildren()
    comments.filter(item => !item.parentId && !item.resolved && item.place?.page === location.pathname).forEach((item, index) => {
      let node: Element | null = null
      try { node = document.querySelector(item.place.element) } catch { /* The page changed. The comment still lists its text. */ }
      if (node && item.place.text && words(node) !== item.place.text) node = [...document.getElementsByTagName(node.localName)].find(other => words(other) === item.place.text) ?? (node.id ? node : null)
      const box = node?.getBoundingClientRect()
      if (!node || !box?.width) return
      const pin = make('button', { className: 'pin', textContent: String(index + 1), title: item.text }, pins)
      pin.setAttribute('aria-label', '查看评论 ' + (index + 1))
      Object.assign(pin.style, { left: box.left + 'px', top: box.top + 'px' })
      pin.onclick = () => {
        close()
        outline(node!)
        card = make('div', { className: 'card' })
        for (const message of [item, ...comments.filter(other => other.parentId === item.id)]) {
          make('small', { textContent: message.author }, card)
          make('p', { textContent: message.text }, card)
        }
        make('button', { className: 'q', textContent: '关闭', onclick: close }, card)
        place(box, card)
      }
    })
  }
  async function load() { try { comments = await call('GET'); draw() } catch (error) { status.textContent = (error as Error).message } }
  const under = (event: MouseEvent) => {
    host.style.display = 'none'
    const node = document.elementFromPoint(event.clientX, event.clientY)
    host.style.display = ''
    return node
  }
  addEventListener('mousemove', event => { if (picking && !event.composedPath().includes(host)) { const node = under(event); if (node) outline(node) } }, true)
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'pointerup'] as const) addEventListener(type, event => { if (picking && !event.composedPath().includes(host)) { event.preventDefault(); event.stopImmediatePropagation() } }, true)
  addEventListener('click', event => {
    if (!picking || event.composedPath().includes(host)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const node = under(event)
    if (!node) return
    pick(false)
    const box = outline(node), form = card = make('div', { className: 'card' })
    const field = make('textarea', { placeholder: '哪里要改？', maxLength: 2000 }, form), problem = make('p', {}, form)
    field.setAttribute('aria-label', '评论内容')
    problem.setAttribute('role', 'alert')
    const send = make('button', { textContent: '发送' }, form)
    make('button', { className: 'q', textContent: '取消', onclick: close }, form).style.marginLeft = '8px'
    send.onclick = async () => {
      if (!field.value.trim()) return
      send.disabled = true
      try {
        await call('POST', { text: field.value, page: location.pathname, selector: path(node), words: words(node), x: box.width ? (event.clientX - box.left) / box.width : 0, y: box.height ? (event.clientY - box.top) / box.height : 0, ...origin(node) })
        close()
        await load()
      } catch (error) { problem.textContent = (error as Error).message; send.disabled = false }
    }
    field.onkeydown = key => { key.stopPropagation(); if (key.key === 'Enter' && (key.metaKey || key.ctrlKey)) send.click() }
    place(box, form)
    field.focus()
  }, true)
  addEventListener('keydown', event => { if (event.key === 'Escape' && (picking || card)) { event.stopImmediatePropagation(); pick(false); close() } }, true)
  let frame = 0
  const redraw = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw) }
  addEventListener('scroll', redraw, true)
  addEventListener('resize', redraw)
  new MutationObserver(redraw).observe(document.body, { subtree: true, childList: true, characterData: true })
  void load()
  setInterval(load, 8000)
}

type Report = { text?: unknown; page?: unknown; selector?: unknown; words?: unknown; x?: unknown; y?: unknown; components?: unknown; place?: { file?: string; url?: string; line?: number; column?: number } }

/** Development servers rewrite modules. Their inline source map leads back to the line someone edits. */
async function sourceLine(upstream: URL, place: Report['place']) {
  if (!place || !Number.isInteger(place.line)) return
  if (place.file) return String(place.file).replace(process.cwd() + '/', '') + ':' + place.line
  const url = URL.parse(String(place.url))
  // The page names this address. Only the development server the author chose may be read.
  if (!url || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return
  const file = decodeURIComponent(url.pathname).replace(/^\/@fs/, '').replace(process.cwd() + '/', '').replace(/^\//, '')
  try {
    // Joined as text. A path starting with // would otherwise name another host.
    const module = await (await fetch(upstream.origin + url.pathname + url.search, { signal: AbortSignal.timeout(4000), redirect: 'error' })).text()
    const map = /\/\/# sourceMappingURL=data:application\/json;(?:charset=[\w-]+;)?base64,([A-Za-z0-9+/=]+)\s*$/.exec(module)
    const entry = map && new SourceMap(JSON.parse(Buffer.from(map[1], 'base64').toString())).findEntry(place.line! - 1, Math.max(0, (place.column ?? 1) - 1))
    if (entry && 'originalLine' in entry) return file + ':' + (entry.originalLine + 1)
  } catch { /* The rewritten line would mislead. The file alone still helps. */ }
  return file
}

const body = async (request: IncomingMessage) => {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request) { size += part.length; if (size > 64 * 1024) throw Error('内容太长。'); parts.push(part) }
  return JSON.parse(Buffer.concat(parts).toString()) as Report
}

const local = (host = '') => /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host)
/** A browser names the page that made the request. Anything but our own address is another site. */
const foreign = ({ host, origin, 'sec-fetch-site': site }: IncomingHttpHeaders) =>
  origin !== undefined && origin !== 'http://' + host && !(origin === 'null' && site === 'same-origin')
/** The development server sees its own address, so its same-origin checks pass. Another site keeps its name and is judged by it. */
function addressed(headers: IncomingHttpHeaders, upstream: URL) {
  const own = 'http://' + headers.host, next: IncomingHttpHeaders = { ...headers, host: upstream.host }
  if (headers.origin !== undefined && !foreign(headers)) next.origin = upstream.origin
  if (headers.referer?.startsWith(own + '/')) next.referer = upstream.origin + headers.referer.slice(own.length)
  return next
}

/** Serve someone's own development page with a comment button. The space credential stays in this process. */
export async function annotate({ upstream, client, room, port, place }: {
  upstream: URL; client: InkflowClient; room: Room; port: number; place: (anchor: string) => unknown
}) {
  const script = `<script>(${overlay.toString()})()</script>`
  async function comments(request: IncomingMessage, response: ServerResponse) {
    const reply = (status: number, value: unknown) => { response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(value)) }
    // Another site can reach this port from the browser, but cannot send this header without permission.
    if (request.headers['x-inkflow-preview'] !== '1') return reply(403, { message: '请从预览页面操作。' })
    try {
      if (request.method === 'GET') return reply(200, (await client.comments(room)).map(({ id, parentId, author, text, resolved, anchor }) => ({ id, parentId, author, text, resolved, place: anchor && place(anchor) })))
      if (request.method !== 'POST') return reply(405, { message: '不支持这项操作。' })
      const { text, page, selector, words, x, y, components, place: at } = await body(request)
      if (typeof text !== 'string' || !text.trim() || typeof selector !== 'string') return reply(400, { message: '请写下评论内容。' })
      const part = (value: unknown) => Math.round(Math.max(0, Math.min(1, Number(value) || 0)) * 1000) / 1000
      const named = Array.isArray(components) && components.length ? components.slice(0, 3).map(String).join(' < ') : ''
      const source = [await sourceLine(upstream, at), named && '组件 ' + named].filter(Boolean).join('，').slice(0, 150)
      const anchor = { kind: 'element', epoch: '', page: String(page).slice(0, 80), ...(source && { source }), selector: selector.slice(0, 180), text: String(words ?? '').slice(0, 40), x: part(x), y: part(y) }
      let encoded = 'ink:1:' + JSON.stringify(anchor)
      if (encoded.length > 500) encoded = 'ink:1:' + JSON.stringify({ ...anchor, selector: selector.split('>').slice(-3).join('>').slice(0, 120), text: anchor.text.slice(0, 20) })
      return reply(201, await client.comment(room, text.trim().slice(0, 2000), { anchor: encoded.length <= 500 ? encoded : undefined, author: '页面评审', person: true }))
    } catch (error) { return reply(502, { message: '评论没有保存：' + (error as Error).message }) }
  }
  const server = createServer((request, response) => {
    // A name that resolves to this machine must not give another site's page a way in.
    if (!local(request.headers.host)) { response.writeHead(403).end(); return }
    // The dev server would take a forwarded write for its own page, so another site's writes stop here.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method!) && foreign(request.headers)) { response.writeHead(403).end(); return }
    if (request.url === '/__inkflow/comments') { void comments(request, response); return }
    const headers = { ...addressed(request.headers, upstream), 'accept-encoding': 'identity' }
    const forward = httpRequest({ hostname: upstream.hostname.replace(/^\[|\]$/g, ''), port: upstream.port || 80, path: request.url, method: request.method, headers }, answer => {
      if (!/text\/html/.test(answer.headers['content-type'] ?? '')) { response.writeHead(answer.statusCode!, answer.headers); answer.pipe(response); return }
      const parts: Buffer[] = []
      answer.on('data', part => parts.push(part))
      answer.on('end', () => {
        const page = Buffer.concat(parts).toString(), at = page.search(/<\/body>/i)
        const next = at < 0 ? page + script : page.slice(0, at) + script + page.slice(at)
        const { 'content-length': _, 'content-security-policy': __, 'transfer-encoding': ___, etag: ____, ...rest } = answer.headers
        response.writeHead(answer.statusCode!, { ...rest, 'content-length': Buffer.byteLength(next) }).end(next)
      })
    })
    forward.on('error', () => { if (!response.headersSent) response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end('打不开 ' + upstream.href + '。请先启动它，再刷新。') })
    request.pipe(forward)
  })
  // Hot reload keeps working through the same address.
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy())
    // Browsers let any page open a socket here and always say which page. Only our own may.
    const { host, origin } = request.headers
    if (!local(host) || origin !== 'http://' + host) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return }
    const peer = connect(Number(upstream.port || 80), upstream.hostname.replace(/^\[|\]$/g, ''), () => {
      const headers = Object.entries(addressed(request.headers, upstream)).map(([name, value]) => name + ': ' + value)
      peer.write(request.method + ' ' + request.url + ' HTTP/1.1\r\n' + headers.join('\r\n') + '\r\n\r\n')
      peer.write(head)
      socket.pipe(peer).pipe(socket)
    })
    peer.on('error', () => socket.destroy())
    socket.on('error', () => peer.destroy())
  })
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', done) })
  return { url: 'http://localhost:' + (server.address() as { port: number }).port + upstream.pathname + upstream.search, close: () => server.close() }
}

/** Run one of the author's own data scripts and read what it prints. */
export function runSource(command: string[], cwd: string): Promise<string> {
  return new Promise((done, fail) => {
    const child = spawn(command[0], command.slice(1), { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = '', errors = ''
    const timer = setTimeout(() => { child.kill('SIGKILL'); fail(Error('60 秒没有结束。')) }, 60_000)
    child.stdout.on('data', part => { output += part; if (output.length > 2_000_000) { child.kill('SIGKILL'); fail(Error('输出超过 2 MB。')) } })
    child.stderr.on('data', part => { errors = (errors + part).slice(-600) })
    child.on('error', error => { clearTimeout(timer); fail(error) })
    child.on('close', code => { clearTimeout(timer); if (code) fail(Error('退出码 ' + code + '。' + errors.trim())); else done(output) })
  })
}
