import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gather, inspectPage, type Problem } from './check.ts'

const candidates = () => [
  process.env.INKFLOW_CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].flatMap(root => root
    ? [root + '\\Google\\Chrome\\Application\\chrome.exe', root + '\\Microsoft\\Edge\\Application\\msedge.exe'] : []),
]
export const findChrome = () => candidates().find(path => path && existsSync(path))

type Message = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string }
type Options = { url: string; cookie: { name: string; value: string; path: string }; width: number; height: number; phone: boolean; /** The work is a web page, not a document or a board. */ web: boolean
  dark?: boolean; /** Pressed one after another before the picture is taken: words on the page, or a CSS selector. */ clicks?: string[]; /** Brought to the top of the picture. */ at?: string; /** The whole length, one screen after another. */ full?: boolean }
type Found = { x: number; y: number; name: string; matches: number } | { missing: string[] }

/** What a person asked for cannot be found. `there` lists what could have been meant. */
export class NotThere extends Error { constructor(readonly wanted: string, readonly there: string[]) { super('页面上没有看得见的「' + wanted + '」。') } }

/** Runs inside the author's page. Finds one visible element by its words or by a selector, and brings it into view. */
function locate(wanted: string, press: boolean): Found {
  const words = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim(), sought = words(wanted)
  const buttons = 'button,a,input,select,textarea,summary,label,option,[role=button],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=menuitem],[role=option],[onclick],[tabindex]'
  const seen = (node: Element) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && node.getClientRects().length > 0
  const said = (node: Element) => words(node.getAttribute('aria-label') || (node as HTMLInputElement).placeholder || node.textContent)
  let found: Element[] = []
  try { found = [...document.querySelectorAll(wanted)].filter(seen) } catch { /* Words, not a selector. */ }
  if (!found.length) {
    const all = [...document.body.querySelectorAll('*')].filter(node => !/^(?:script|style|template|noscript)$/i.test(node.tagName) && said(node).includes(sought) && seen(node))
    // The innermost element holds the words themselves. Everything around it holds them too.
    const inner = all.filter(node => !all.some(other => other !== node && node.contains(other)))
    found = press ? [...new Set(inner.map(node => node.closest(buttons) ?? node))] : inner
    // Exact words first. When pressing, a real button comes before a sentence that mentions it.
    const rank = (node: Element) => (press && !node.matches(buttons) ? 2 : 0) + (said(node) === sought ? 0 : 1)
    found.sort((a, b) => rank(a) - rank(b))
  }
  const node = found[0]
  if (!node) return { missing: [...new Set([...document.querySelectorAll(press ? buttons : 'h1,h2,h3,h4')].filter(seen).map(item => said(item).slice(0, 24)).filter(Boolean))].slice(0, 20) }
  node.scrollIntoView({ block: press ? 'center' : 'start', inline: 'nearest', behavior: 'instant' })
  // A heading right at the edge looks cut off.
  if (!press) for (let at = node.parentElement; at; at = at.parentElement) if (at === document.scrollingElement || /auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) { at.scrollBy({ top: -16, behavior: 'instant' }); break }
  const box = node.getClientRects()[0]
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, name: node.tagName.toLowerCase() + (words(node.textContent) ? '「' + words(node.textContent).slice(0, 24) + '」' : ''), matches: found.length }
}

/** Runs inside a page. Scrolls the page, or the large area which scrolls in its place, and says where it is. Without a place it only looks, and says how far the words and pictures reach: a page can end in empty space. */
function scrollPage(top?: number) {
  const root = document.scrollingElement as HTMLElement
  const area = (node: Element) => node.clientWidth * node.clientHeight
  const inner = root.scrollHeight > root.clientHeight + 1 ? undefined : [...document.body.querySelectorAll<HTMLElement>('*')]
    .filter(node => node.scrollHeight > node.clientHeight + 1 && area(node) > innerWidth * innerHeight * .4 && /auto|scroll/.test(getComputedStyle(node).overflowY)).sort((a, b) => area(b) - area(a))[0]
  const node = inner ?? root
  if (top !== undefined) node.scrollTo({ top, behavior: 'instant' })
  const from = inner ? inner.getBoundingClientRect().top + inner.clientTop : 0
  let end = 0
  if (top === undefined) for (const item of (inner ?? document.body).querySelectorAll('*')) {
    if (!item.matches('img,svg,canvas,video,iframe,input,textarea,select') && ![...item.childNodes].some(child => child.nodeType === 3 && child.textContent!.trim())) continue
    const box = item.getBoundingClientRect()
    if (box.width && box.height && box.bottom > end && item.checkVisibility({ visibilityProperty: true, opacityProperty: true })) end = box.bottom
  }
  return { top: node.scrollTop, all: node.scrollHeight, end: Math.min(node.scrollHeight, end - from + node.scrollTop), from, shown: inner ? inner.clientHeight : innerHeight }
}

/** Open a page in a separate, temporary browser profile. The grant is stored as a cookie, never in the address. */
export async function capture(chrome: string, { url, cookie, width, height, phone, web, dark, clicks = [], at, full }: Options) {
  const profile = mkdtempSync(join(tmpdir(), 'inkflow-shot-'))
  const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', '--mute-audio', ...dark ? ['--blink-settings=preferredColorScheme=0'] : [], 'about:blank'], { stdio: 'ignore' })
  const closed = new Promise<void>(done => { browser.once('exit', () => done()); browser.once('error', () => done()) })
  let socket: WebSocket | undefined
  const deadline = Date.now() + 40000
  const pause = (ms: number) => new Promise(done => setTimeout(done, ms))
  try {
    const portFile = join(profile, 'DevToolsActivePort')
    while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
      if (Date.now() > deadline || browser.exitCode !== null) throw new Error('浏览器没有启动。')
      await pause(60)
    }
    const [port, path] = readFileSync(portFile, 'utf8').split('\n')
    const connection = socket = new WebSocket('ws://127.0.0.1:' + port + path)
    await new Promise((done, fail) => { connection.onopen = done; connection.onerror = () => fail(new Error('无法连接浏览器。')) })
    const pending = new Map<number, { done: (value: any) => void; fail: (error: Error) => void }>()
    const errors = new Set<string>(), frames = new Map<string, string>()
    let next = 0
    const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((done, fail) => {
      pending.set(++next, { done, fail })
      connection.send(JSON.stringify({ id: next, method, params, sessionId }))
      setTimeout(() => { if (pending.delete(next)) fail(new Error('浏览器没有响应。')) }, 20000).unref()
    })
    // The author's page runs in an isolated frame, which is a separate debugging target.
    const watch = async (sessionId: string) => {
      await Promise.all([send('Runtime.enable', {}, sessionId), send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId)])
    }
    connection.onmessage = event => {
      const message = JSON.parse(String(event.data)) as Message
      if (message.id) {
        const waiter = pending.get(message.id)
        pending.delete(message.id)
        if (message.error) waiter?.fail(new Error(message.error.message)); else waiter?.done(message.result)
      } else if (message.method === 'Target.attachedToTarget') {
        if (message.params.targetInfo.type === 'iframe') frames.set(message.params.sessionId, message.params.targetInfo.targetId)
        void watch(message.params.sessionId).catch(() => {})
      } else if (message.method === 'Target.detachedFromTarget') frames.delete(message.params.sessionId)
      else if (message.method === 'Runtime.exceptionThrown') {
        const detail = message.params.exceptionDetails
        errors.add(String(detail.exception?.description ?? detail.text).replace(/data:\S*?(:\d+:\d+)/g, '页面$1').slice(0, 300))
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        errors.add(message.params.args.map((arg: any) => arg.value ?? arg.description ?? '').join(' ').slice(0, 300))
      }
    }
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    await Promise.all([send('Page.enable', {}, sessionId), watch(sessionId),
      send('Network.setCookie', { ...cookie, url: new URL(url).origin, httpOnly: true, sameSite: 'Strict' }, sessionId),
      send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: phone }, sessionId)])
    await send('Page.navigate', { url }, sessionId)
    const ready = `document.readyState === 'complete' && !!document.querySelector('.if-surface') && !/正在读取作品|正在打开/.test(document.body.innerText)`
    while (!(await send('Runtime.evaluate', { expression: ready, returnByValue: true }, sessionId)).result.value) {
      if (Date.now() > deadline) throw new Error('页面没有在 40 秒内打开。')
      await pause(120)
    }
    // Diagrams, fonts and entrance animations finish after the document opens.
    await pause(2000)
    const run = async (expression: string, where = sessionId) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true }, where)
      if (exceptionDetails) throw new Error('页面里的检查没有完成：' + String(exceptionDetails.exception?.description ?? exceptionDetails.text).slice(0, 200))
      return result.value
    }
    // A web page is the first frame. A document is the site's own page, with web pages inside it.
    const pages = [...frames.keys()].slice(0, web ? 1 : undefined)
    if (clicks.length && !pages.length) throw new Error('--click 只能点网页里的东西，这件作品里没有网页。')
    const find = async (wanted: string, press: boolean) => {
      const there: string[] = []
      // Pressing something of the site itself could change or publish the work, so only the author's pages are pressed.
      for (const where of web || press ? pages : [sessionId, ...pages]) {
        const found = await run('(' + locate + ')(' + JSON.stringify(wanted) + ',' + press + ')', where) as Found
        if (!('missing' in found)) return { ...found, where }
        there.push(...found.missing)
      }
      throw new NotThere(wanted, there)
    }
    const clicked: { name: string; matches: number }[] = []
    for (const wanted of clicks) {
      const { name, matches, x, y, where } = await find(wanted, true)
      const { backendNodeId } = await send('DOM.getFrameOwner', { frameId: frames.get(where) }, sessionId)
      const { model } = await send('DOM.getBoxModel', { backendNodeId }, sessionId)
      const spot = { x: model.content[0] + x, y: model.content[1] + y, button: 'left', clickCount: 1 }
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...spot, ...type === 'mouseMoved' && { button: 'none', clickCount: 0 } }, sessionId)
      clicked.push({ name, matches })
      await pause(500)
    }
    if (at) { await find(at, false); await pause(400) }
    const picture = async (clip?: object) => Buffer.from((await send('Page.captureScreenshot', { format: 'png', ...clip && { clip } }, sessionId)).data, 'base64')
    const images: Buffer[] = []
    let length: number | undefined, cut = false, below = 0
    const inside = web ? pages[0] : sessionId
    if (full) {
      if (!inside) throw new Error('页面里没有可以截的内容。')
      // The editor's floating tools would cover a few lines of every screen.
      if (!web) await run(`document.head.append(Object.assign(document.createElement('style'),{textContent:'.ink-tools.ink-float{display:none!important}'}))`)
      const frame = await run(`(()=>{const box=document.querySelector('.if-surface${web ? ' iframe' : ''}').getBoundingClientRect();return{x:box.x,y:box.y,width:box.width,height:Math.min(box.height,innerHeight-box.y)}})()`) as { x: number; y: number; width: number; height: number }
      const most = 20, move = (top: number) => run('(' + scrollPage + ')(' + top + ')', inside) as Promise<{ top: number; all: number; from: number; shown: number }>
      const { from, shown } = await move(0), start = web ? frame.y + from : from, step = Math.floor(Math.min(shown, frame.y + frame.height - start))
      for (let top = 0; images.length < most; top += step) {
        // The page may grow while it is read, so its length is asked for at every stop.
        const now = await move(top)
        await pause(350)
        length = now.all
        // The last stop cannot scroll a whole screen. Only what was not shown yet is kept.
        const skip = Math.max(0, Math.round(top - now.top)), y = images.length ? start + skip : frame.y
        if (skip >= step) break
        images.push(await picture({ x: frame.x, y, width: frame.width, height: start + step - y, scale: 1 }))
        if (now.top + step >= now.all - 1) break
        cut = images.length === most
      }
    } else {
      images.push(await picture())
      // One screen can look finished while most of the work is below it. Not knowing is no reason to lose the picture.
      const now = inside && await run('(' + scrollPage + ')()', inside).catch(() => undefined) as { top: number; end: number; shown: number } | undefined
      if (now) below = Math.max(0, now.end - now.top - now.shown) / now.shown
    }
    // The picture is taken first: what follows changes the width of the page.
    const look = async () => (await Promise.all([...frames.keys()].map(async frame => {
      const found = await send('Runtime.evaluate', { expression: '(' + inspectPage + ')()', returnByValue: true }, frame).catch(() => undefined)
      return found?.result?.value as { width: number; problems: Problem[] } | undefined
    }))).filter(found => !!found)
    const seen = await look()
    if (seen.length) {
      const other = width > 600 ? { width: 390, height: 844, mobile: true } : { width: 1280, height: 900, mobile: false }
      await send('Emulation.setDeviceMetricsOverride', { ...other, deviceScaleFactor: 1 }, sessionId)
      await pause(900)
      seen.push(...await look())
    }
    return { images, length, cut, below, clicked, errors: [...errors].slice(0, 10), problems: gather(seen) }
  } finally {
    socket?.close()
    browser.kill()
    await Promise.race([closed, pause(3000)])
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
