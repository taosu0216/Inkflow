import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { ArrowRight, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { extension, sizeOf } from './kinds'
import type { Sheets, Taken } from './sheets'
import { createStack } from './stack'

type Item = { page: number; thumb: string; taken?: Taken; failed?: boolean; landed?: boolean }
const two = (value: number) => String(value).padStart(2, '0')
/** Room beside the page for the tabs. */
const beside = 40, tabHeight = 26

/** Pictures of the pages, all as large as the first one, so every sheet of the stack is the same size. */
function createPictures(sheets: Sheets, width: number, height: number) {
  const stop = new AbortController(), drawn = new Map<number, HTMLCanvasElement>(), asked = new Map<number, Promise<HTMLCanvasElement>>()
  const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(6e6 / (width * height)))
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
      for (const old of asked.keys()) { if (asked.size <= 8) break; asked.delete(old); drawn.delete(old) }
      return known
    },
    close: () => stop.abort(),
  }
}

/** A stack of paper. Pages turn over, and one can be pulled out as a file of its own. A click opens the view for reading. */
export function Paper({ sheets, name, page, turn, read, paused }: { sheets: Sheets; name: string; page: number; turn: (page: number) => void; read: () => void; paused: boolean }) {
  const { count, first } = sheets
  const desk = useRef<HTMLDivElement>(null), holder = useRef<HTMLDivElement>(null), air = useRef<HTMLDivElement>(null), tray = useRef<HTMLDivElement>(null)
  const stack = useRef<ReturnType<typeof createStack>>(undefined), pictures = useRef<ReturnType<typeof createPictures>>(undefined)
  const [room, measure] = useState(0)
  const [items, setItems] = useState<Item[]>([])
  const [pulling, pull] = useState(false)
  const busy = useRef(false), press = useRef<{ x: number; y: number; id: number; way?: 'out' | 'next' }>(undefined), entered = useRef(0)

  const aspect = first.height / first.width
  const width = room && Math.floor(Math.min(room - beside * 2, Math.min(innerHeight * .72, 660) / aspect)), height = Math.round(width * aspect)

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
      stack.current!.show(page, picture)
      // The neighbours are ready before anyone turns to them.
      for (const next of [page + 1, page - 1]) if (current && next >= 1 && next <= count) await from.get(next)
    })
    return () => { current = false }
  }, [sheets, page, width, height, paused])

  const go = (next: number) => { if (!busy.current) turn(Math.max(1, Math.min(count, next))) }
  const under = () => pictures.current?.drawn.get(page + 1) ?? pictures.current?.drawn.get(page - 1)

  async function take() {
    const picture = pictures.current?.drawn.get(page)
    if (busy.current || !picture) return
    busy.current = true
    const small = document.createElement('canvas')
    small.height = 88
    small.width = Math.round(88 / aspect)
    small.getContext('2d')!.drawImage(picture, 0, 0, small.width, small.height)
    const write = (change: Partial<Item>) => setItems(list => list.map(item => item.page === page ? { ...item, ...change } : item))
    // The place it goes to has to exist before the page can fly there.
    flushSync(() => setItems(list => [...list.filter(item => item.page !== page), { page, thumb: small.toDataURL() }]))
    const made = sheets.take(page).then(taken => write({ taken, failed: false }), () => write({ failed: true }))
    const spot = tray.current!.lastElementChild!.querySelector('img')!.getBoundingClientRect()
    stack.current!.grab(under())
    await stack.current!.send(spot)
    write({ landed: true })
    pull(false)
    await made
    busy.current = false
  }

  const down = (event: PointerEvent) => { if (event.button === 0 && !busy.current) press.current = { x: event.clientX, y: event.clientY, id: event.pointerId } }
  function move(event: PointerEvent<HTMLDivElement>) {
    const from = press.current
    if (!from || from.id !== event.pointerId) return
    const x = event.clientX - from.x, y = event.clientY - from.y
    if (!from.way) {
      if (Math.abs(x) < 6 || Math.abs(x) < Math.abs(y)) return
      event.currentTarget.setPointerCapture(event.pointerId)
      from.way = x > 0 ? 'out' : 'next'
      if (from.way === 'next') go(page + 1)
      else if (stack.current!.grab(under())) pull(true)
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
    else { stack.current!.release(); pull(false) }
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
  const along = (event: PointerEvent<HTMLElement>) => {
    const { top, height } = event.currentTarget.getBoundingClientRect()
    go(Math.ceil((event.clientY - top) / height * count))
  }
  function download({ page, taken }: Item) {
    const link = document.createElement('a'), ending = extension(name)
    link.href = URL.createObjectURL(taken!.blob)
    link.download = (ending ? name.slice(0, -ending.length - 1) : name) + ' 第 ' + page + ' 页.' + taken!.ending
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }
  // A long file has room for some of its pages only. Pointing between two tabs still finds the page there.
  const tabs = useMemo(() => {
    const fit = Math.min(count, Math.floor(height / tabHeight))
    return Array.from({ length: fit }, (_, index) => fit === 1 ? 1 : Math.round(1 + index * (count - 1) / (fit - 1)))
  }, [count, height])
  // Tabs stay clear of the corners, or they would show from under the page.
  const place = (number: number) => Math.max(tabHeight / 2 + 2, Math.min(height - tabHeight / 2 - 2, (number - .5) / count * height))

  return <div className="ink-desk" ref={desk} data-pulling={pulling || undefined}>
    <div className="ink-stack" style={{ width, height }}>
      {Array.from({ length: Math.min(4, count - page) }, (_, index) => <i key={index} style={{ transform: `translate(${(index + 1) * 1.5}px, ${(index + 1) * 2.5}px)`, zIndex: -index }} />)}
      {width > 0 && count > 1 && <div className="ink-stack-rail" role="slider" tabIndex={0} aria-label="翻到哪一页" aria-orientation="vertical" aria-valuemin={1} aria-valuemax={count} aria-valuenow={page}
        onPointerEnter={() => { entered.current = performance.now() }} onKeyDown={keys}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); along(event) }}
        // Crossing it on the way elsewhere turns nothing.
        onPointerMove={event => { if (event.pointerType === 'mouse' ? performance.now() - entered.current > 90 : event.buttons) along(event) }}>
        {tabs.filter(tab => Math.abs(place(tab) - place(page)) > tabHeight * .8).map(tab => <span key={tab} style={{ top: place(tab) }}>{two(tab)}</span>)}
        <span data-current="" style={{ top: place(page) }}>{two(page)}</span>
      </div>}
      <div className="ink-stack-page" ref={holder} tabIndex={0} role="button" aria-label={'第 ' + page + ' 页，打开阅读'}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys} />
    </div>
    {width > 0 && <div className="ink-stack-foot" style={{ width }}>
      <button type="button" onClick={() => void take()}>往右拉，取出这一页<ArrowRight size={13} /></button>
      {count > 1 && <nav aria-label="翻页">
        <button type="button" aria-label="上一页" title="上一页" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft size={16} /></button>
        <span aria-live="polite" aria-label={'第 ' + page + ' 页，共 ' + count + ' 页'}>{[...two(page)].map((digit, index) => <b key={index + digit}>{digit}</b>)} / {two(count)}</span>
        <button type="button" aria-label="下一页" title="下一页" disabled={page >= count} onClick={() => go(page + 1)}><ChevronRight size={16} /></button>
      </nav>}
    </div>}
    {items.length > 0 && <div className="ink-stack-tray" ref={tray} style={{ width }}>{items.map(item => <div key={item.page}>
      <img src={item.thumb} alt="" draggable={false} data-landed={item.landed || undefined} />
      <p><b>第 {item.page} 页</b><small role={item.failed ? 'alert' : undefined}>{item.failed ? '没能取出来，请再拉一次' : item.taken ? item.taken.ending.toUpperCase() + ' · ' + sizeOf(item.taken.blob.size) : '正在取出…'}</small></p>
      {item.taken && <button type="button" aria-label={'下载第 ' + item.page + ' 页'} title="下载这一页" onClick={() => download(item)}><Download size={16} /></button>}
    </div>)}</div>}
    <div className="ink-stack-air" ref={air} aria-hidden="true" />
  </div>
}
