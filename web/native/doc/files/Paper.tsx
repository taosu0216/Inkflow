import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ArrowRight, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { extension, sizeOf } from './kinds'
import type { Sheets, Taken } from './sheets'
import { createStack, type Tab } from './stack'

type Item = { page: number; thumb: string; taken?: Taken; failed?: boolean; landed?: boolean }
const two = (value: number) => String(value).padStart(2, '0')
/** Every stack covers about the same area, whatever the shape of its pages. */
const area = 256 * 352, beside = 34
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

export function paperSize(room: number, aspect: number) {
  const width = Math.floor(Math.min(room - beside * 2, Math.sqrt(area / aspect), 470 / aspect))
  return { width, height: Math.round(width * aspect) }
}
/** Hand-cut labels: no two stick out quite as far. */
const uneven = (page: number) => [0, 1.5, -1, 1, 2, -.5][page % 6]

function drawTab(page: number, width: number, height: number) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!, ratio = Math.min(devicePixelRatio || 1, 2)
  canvas.width = width * ratio
  canvas.height = height * ratio
  pen.scale(ratio, ratio)
  pen.fillStyle = '#dddbd6'
  pen.fillRect(0, 0, width, height)
  pen.fillStyle = '#fbfaf8'
  pen.fillRect(0, .5, width - .5, height - 1)
  pen.fillStyle = '#2b2a27'
  pen.font = '500 10px system-ui, sans-serif'
  pen.textAlign = 'right'
  pen.textBaseline = 'middle'
  pen.fillText(two(page), width - 3.5, height / 2 + .5)
  return canvas
}

/** One digit of the page number. The old one rolls out as the new one rolls in. */
function Digit({ digit, up }: { digit: string; up: boolean }) {
  const [pair, set] = useState({ now: digit, old: '' })
  if (pair.now !== digit) set({ now: digit, old: pair.now })
  return <b data-up={up || undefined}>{pair.old && <i key={pair.old + pair.now} aria-hidden="true">{pair.old}</i>}<span key={pair.now} data-new={pair.old ? '' : undefined}>{pair.now}</span></b>
}


/** Pictures of the pages, all as large as the first one, so every sheet of the stack is the same size. */
function createPictures(sheets: Sheets, width: number, height: number) {
  const stop = new AbortController(), drawn = new Map<number, HTMLCanvasElement>(), asked = new Map<number, Promise<HTMLCanvasElement>>()
  // The stack leans, so its pictures are drawn twice as fine as the screen. Small words stay sharp that way.
  const ratio = Math.min(2 * (devicePixelRatio || 1), 4, Math.sqrt(6e6 / (width * height)))
  async function make(page: number) {
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, canvas.width, canvas.height)
    try {
      const own = await sheets.size(page), scale = Math.min(width / own.width, height / own.height)
      const picture = await sheets.draw(page, own.width * scale, ratio, stop.signal)
      const across = Math.min(canvas.width, Math.round(own.width * scale * ratio)), down = Math.min(canvas.height, Math.round(own.height * scale * ratio))
      pen.drawImage(picture, (canvas.width - across) / 2, (canvas.height - down) / 2, across, down)
      picture.width = 0
    } catch {
      pen.fillStyle = '#666'
      pen.font = 15 * ratio + 'px sans-serif'
      pen.textAlign = 'center'
      pen.fillText('这一页画不出来', canvas.width / 2, canvas.height / 2)
    }
    return canvas
  }
  return {
    drawn,
    get(page: number) {
      const known = asked.get(page) ?? make(page).then(canvas => { drawn.set(page, canvas); return canvas })
      // The ones used last stay. The rest are drawn again when someone returns to them.
      asked.delete(page)
      asked.set(page, known)
      for (const old of asked.keys()) { if (asked.size <= 6) break; asked.delete(old); drawn.delete(old) }
      return known
    },
    close: () => stop.abort(),
  }
}

/** Where the reader is. A click on the number asks for another page. */
function Count({ page, count, up, go }: { page: number; count: number; up: boolean; go: (page: number) => void }) {
  const [asking, ask] = useState(false)
  const done = (field: HTMLInputElement) => { ask(false); if (/^\d+$/.test(field.value.trim())) go(Number(field.value)) }
  return <span className="ink-stack-count">
    <button type="button" aria-label="上一页" title="上一页" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft size={15} /></button>
    {asking ? <input autoFocus inputMode="numeric" aria-label={'到第几页，共 ' + count + ' 页'} defaultValue={page} maxLength={5} onFocus={event => event.target.select()} onBlur={event => done(event.target)} onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
      if (event.key === 'Escape') { event.currentTarget.value = ''; event.currentTarget.blur() }
    }} /> : <button type="button" title="输入页码" aria-label={'第 ' + page + ' 页，共 ' + count + ' 页，点一下输入页码'} onClick={() => ask(true)}>{[...two(page)].map((digit, index) => <Digit key={index} digit={digit} up={up} />)}</button>}
    <span aria-live="polite" aria-label={'第 ' + page + ' 页'}> / {two(count)}</span>
    <button type="button" aria-label="下一页" title="下一页" disabled={page >= count} onClick={() => go(page + 1)}><ChevronRight size={15} /></button>
  </span>
}

/** The same sheet, blank, while its file is being read. */
export const BlankPaper = ({ label, children }: { label: ReactNode; children: string }) => <div className="ink-desk"><div className="ink-stack" style={{ width: 256, height: 352 }}>
  <div className="ink-stack-blank" role="status">{children}</div></div><div className="ink-stack-foot" style={{ width: 256 }}><div>{label}</div></div></div>

/** A stack of paper. Pages turn over, and one can be pulled out as a file of its own. A click opens the view for reading. */
export function Paper({ sheets, name, page, turn, read, paused, label, tools }: { sheets: Sheets; name: string; page: number; turn: (page: number) => void; read: () => void; paused: boolean; label: ReactNode; tools: ReactNode }) {
  const { count, first } = sheets
  const desk = useRef<HTMLDivElement>(null), holder = useRef<HTMLDivElement>(null), air = useRef<HTMLDivElement>(null), tray = useRef<HTMLDivElement>(null)
  const stack = useRef<ReturnType<typeof createStack>>(undefined), pictures = useRef<ReturnType<typeof createPictures>>(undefined)
  const [room, measure] = useState(0)
  const [items, setItems] = useState<Item[]>([])
  const [pulling, pull] = useState(false)
  // The page someone points at on the labels. It opens once the pointer rests there.
  const [aimed, aim] = useState<number>(), resting = useRef(0)
  const busy = useRef(false), press = useRef<{ x: number; y: number; id: number; way?: 'out' | 'next' }>(undefined), entered = useRef(0), last = useRef(page)

  const { width, height } = room ? paperSize(room, first.height / first.width) : { width: 0, height: 0 }

  // A long file has room for some of its pages only. Pointing between two tabs still finds the page there.
  const tabs = useMemo(() => {
    const fit = Math.min(count, Math.max(2, Math.floor(height * .87 / 30))), pitch = Math.min(51, height * .87 / fit)
    return { height: Math.round(pitch * .82), list: Array.from({ length: fit }, (_, index) => fit === 1 ? 1 : Math.round(1 + index * (count - 1) / (fit - 1))),
      top: height * .075 + pitch / 2, span: pitch * (fit - 1) }
  }, [count, height])
  const place = (number: number) => count === 1 ? tabs.top : tabs.top + (number - 1) / (count - 1) * tabs.span
  const reach = (number: number, current: boolean) => (current ? 19 : 15) + (number > 99 ? 6 : 0) + uneven(number)
  /** The label as it goes along with its sheet. */
  const tabOf = (number: number): Tab | undefined => {
    const out = reach(number, true)
    return count > 1 && desk.current!.matches(':hover,:focus-within') ? { picture: drawTab(number, out + 8, tabs.height), out, width: out + 8, top: place(number) - tabs.height / 2, height: tabs.height } : undefined
  }

  useEffect(() => {
    let timer = 0
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor(entry.contentRect.width)
      clearTimeout(timer)
      timer = window.setTimeout(() => measure(next), 80)
    })
    measure(Math.floor(desk.current!.clientWidth))
    observer.observe(desk.current!)
    const made = createStack(desk.current!, holder.current!, air.current!)
    stack.current = made
    return () => { observer.disconnect(); clearTimeout(timer); made.close() }
  }, [])
  useEffect(() => {
    if (!width) return
    const made = createPictures(sheets, width, height)
    pictures.current = made
    return () => made.close()
  }, [sheets, width, height])
  useEffect(() => {
    const from = pictures.current
    if (!width || paused || !from) return
    let current = true
    void from.get(page).then(async picture => {
      if (!current) return
      stack.current!.show(page, picture, tabOf(last.current), tabOf(page))
      last.current = page
      // The neighbours are ready before anyone turns to them.
      for (const next of [page + 1, page - 1]) if (current && next >= 1 && next <= count) await from.get(next)
    })
    return () => { current = false }
  }, [sheets, page, width, height, paused])

  const before = useRef({ page, up: true })
  if (before.current.page !== page) before.current = { page, up: page > before.current.page }
  const go = (next: number) => { if (!busy.current) turn(Math.max(1, Math.min(count, next))) }
  const under = () => pictures.current?.drawn.get(page + 1) ?? pictures.current?.drawn.get(page - 1)

  async function take() {
    const picture = pictures.current?.drawn.get(page)
    if (busy.current || !picture) return
    busy.current = true
    pull(true)
    // Asked for with the button, the sheet comes out by itself first.
    if (stack.current!.grab(under(), undefined, tabOf(page))) {
      for (let at = 1; at <= 16; at++) { const part = at / 16; stack.current!.drag(width * .6 * part * part * (3 - 2 * part), -8 * part); await wait(16) }
    }
    stack.current!.release('out')
    const small = document.createElement('canvas')
    small.height = 144
    small.width = Math.round(144 * width / height)
    const pen = small.getContext('2d')!
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(picture, 0, 0, small.width, small.height)
    const write = (change: Partial<Item>) => setItems(list => list.map(item => item.page === page ? { ...item, ...change } : item))
    let done: Partial<Item> | undefined
    const made = sheets.take(page).then(taken => { done = { taken, failed: false } }, () => { done = { failed: true } })
    // It lies flat for a moment, usually until its file is ready.
    await Promise.all([wait(260), Promise.race([made, wait(900)])])
    // The place it goes to has to exist before the page can fly there.
    flushSync(() => setItems(list => [...list.filter(item => item.page !== page), { page, thumb: small.toDataURL() }]))
    const spot = tray.current!.lastElementChild!.querySelector('img')!.getBoundingClientRect()
    await stack.current!.send(spot, () => pull(false))
    write({ landed: true })
    if (!done) await made
    write(done!)
    busy.current = false
  }

  const down = (event: PointerEvent) => { if (event.button === 0 && !busy.current) press.current = { x: event.clientX, y: event.clientY, id: event.pointerId } }
  function move(event: PointerEvent<HTMLDivElement>) {
    const from = press.current
    if (!from || from.id !== event.pointerId) return
    const x = event.clientX - from.x, y = event.clientY - from.y
    if (!from.way) {
      if (Math.abs(x) < 5 || Math.abs(x) < Math.abs(y)) return
      event.currentTarget.setPointerCapture(event.pointerId)
      from.way = x > 0 ? 'out' : 'next'
      const box = event.currentTarget.getBoundingClientRect()
      if (from.way === 'next') go(page + 1)
      else if (stack.current!.grab(under(), { x: from.x - (box.left + box.right) / 2, y: from.y - (box.top + box.bottom) / 2 }, tabOf(page))) pull(true)
    }
    if (from.way === 'out') stack.current!.drag(x, y)
  }
  function up(event: PointerEvent) {
    const from = press.current
    press.current = undefined
    if (!from) return
    if (!from.way) { if (event.type === 'pointerup' && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 6) read(); return }
    if (from.way !== 'out') return
    if (event.type === 'pointerup' && stack.current!.out()) void take()
    else { stack.current!.release('home'); pull(false) }
  }
  function keys(event: KeyboardEvent) {
    const next = { ArrowLeft: page - 1, ArrowUp: page - 1, PageUp: page - 1, ArrowRight: page + 1, ArrowDown: page + 1, PageDown: page + 1, Home: 1, End: count }[event.key]
    const open = event.key === 'Enter' && event.currentTarget === holder.current
    if (next === undefined && !open) return
    event.preventDefault()
    event.stopPropagation()
    if (open) read()
    else go(next!)
  }
  function along(event: PointerEvent<HTMLElement>, now: boolean) {
    if (busy.current) return
    const { top } = event.currentTarget.getBoundingClientRect()
    const next = Math.max(1, Math.min(count, Math.round(1 + (event.clientY - top - tabs.top) / (tabs.span || 1) * (count - 1))))
    if (next === aimed && !now) return
    clearTimeout(resting.current)
    aim(next)
    if (now) go(next)
    else resting.current = window.setTimeout(() => go(next), 110)
  }
  const away = () => { clearTimeout(resting.current); aim(undefined) }
  useEffect(() => () => clearTimeout(resting.current), [])
  const pointed = aimed ?? page
  const plain = (() => { const ending = extension(name); return ending ? name.slice(0, -ending.length - 1) : name })()
  const nameOf = (item: Item) => plain + ' — ' + two(item.page) + (item.taken ? '.' + item.taken.ending : '')
  function download(item: Item) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(item.taken!.blob)
    link.download = nameOf(item)
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }
  // A longer file is a thicker stack.
  const thick = Math.min(count - 1, count > 60 ? 9 : count > 20 ? 6 : 4), step = thick > 4 ? 2.6 : 3.3
  const listed = tabs.list.filter(tab => tab !== pointed && (count === tabs.list.length || Math.abs(place(tab) - place(pointed)) > tabs.height * .7))

  return <div className="ink-desk" ref={desk} data-pulling={pulling || undefined}>
    <div className="ink-stack" style={{ width, height }}>
      {Array.from({ length: thick }, (_, index) => <i key={index} style={{ zIndex: -1 - index, transform: `translate(${[1.5, 1, 2.5, 2][index % 4]}px, ${(index + 1) * step}px) rotate(${[.12, -.3, .22, -.1][index % 4]}deg)` }} />)}
      {width > 0 && count > 1 && <div className="ink-stack-rail" role="slider" tabIndex={0} aria-label="翻到哪一页" aria-orientation="vertical" aria-valuemin={1} aria-valuemax={count} aria-valuenow={page}
        onPointerEnter={() => { entered.current = performance.now() }} onKeyDown={keys}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); along(event, true) }} onPointerLeave={away}
        // Crossing it on the way elsewhere turns nothing.
        onPointerMove={event => { if (event.pointerType === 'mouse' ? performance.now() - entered.current > 60 : event.buttons) along(event, false) }}>
        {[...listed, pointed].map(tab => <span key={tab} data-current={tab === pointed ? '' : undefined} style={{ top: place(tab) - tabs.height / 2, height: tabs.height, lineHeight: tabs.height + 'px', width: reach(tab, tab === pointed) + 8 }}>{two(tab)}</span>)}
      </div>}
      <div className="ink-stack-page" ref={holder} tabIndex={0} role="button" aria-label={'第 ' + page + ' 页，打开阅读'}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys} />
      <div className="ink-stack-air" ref={air} aria-hidden="true" />
    </div>
    {width > 0 && <div className="ink-stack-foot" style={{ width: Math.max(width, 236), marginTop: 24 + thick * step }}>
      <div>{label}{tools}{count > 1 && <Count page={page} count={count} up={before.current.up} go={go} />}</div>
      <button type="button" data-done={items.length ? '' : undefined} onClick={() => void take()}>往右拉，取出这一页<ArrowRight size={13} /></button>
    </div>}
    {items.length > 0 && <div className="ink-stack-tray" ref={tray} style={{ width: Math.max(width, 236) + 16 }}>{items.map(item => <div key={item.page} data-ready={item.landed && (item.taken || item.failed) ? '' : undefined}>
      <img src={item.thumb} alt="" draggable={false} data-landed={item.landed || undefined} />
      <p><b title={nameOf(item)}>{nameOf(item)}</b><small role={item.failed ? 'alert' : undefined}>{item.failed ? '没能取出来，请再拉一次' : item.taken ? '1 页 · ' + sizeOf(item.taken.blob.size) : '正在取出…'}</small></p>
      {item.taken && <button type="button" aria-label={'下载第 ' + item.page + ' 页'} title="下载这一页" onClick={() => download(item)}><Download size={16} /></button>}
    </div>)}</div>}
  </div>
}
