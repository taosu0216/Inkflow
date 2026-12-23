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
type Options = { url: string; cookie: { name: string; value: string; path: string }; width: number; height: number; phone: boolean; /** Whether the page is the author's own and can be looked over. */ check: boolean }

/** Open a page in a separate, temporary browser profile. The grant is stored as a cookie, never in the address. */
export async function capture(chrome: string, { url, cookie, width, height, phone, check }: Options) {
  const profile = mkdtempSync(join(tmpdir(), 'inkflow-shot-'))
  const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' })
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
    const errors = new Set<string>(), frames = new Set<string>()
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
        if (message.params.targetInfo.type === 'iframe') frames.add(message.params.sessionId)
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
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId)
    // The picture is taken first: what follows changes the width of the page.
    const look = async () => (await Promise.all([...frames].map(async frame => {
      const found = await send('Runtime.evaluate', { expression: '(' + inspectPage + ')()', returnByValue: true }, frame).catch(() => undefined)
      return found?.result?.value as { width: number; problems: Problem[] } | undefined
    }))).filter(found => !!found)
    const seen = await look()
    if (seen.length && check) {
      const other = width > 600 ? { width: 390, height: 844, mobile: true } : { width: 1280, height: 900, mobile: false }
      await send('Emulation.setDeviceMetricsOverride', { ...other, deviceScaleFactor: 1 }, sessionId)
      await pause(900)
      seen.push(...await look())
    }
    return { image: Buffer.from(data, 'base64'), errors: [...errors].slice(0, 10), problems: check ? gather(seen) : [] }
  } finally {
    socket?.close()
    browser.kill()
    await Promise.race([closed, pause(3000)])
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
