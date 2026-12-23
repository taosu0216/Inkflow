import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react'
import type { Sheets, Size } from './sheets'

/** Draws while it is near the visible part, and lets the picture go again after, so a long file stays light. */
function Page({ sheets, number, scale, root }: { sheets: Sheets; number: number; scale: number; root: RefObject<HTMLDivElement | null> }) {
  const box = useRef<HTMLDivElement>(null)
  const [near, approach] = useState(false)
  const [own, measure] = useState<Size>(sheets.first)
  const [failed, fail] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(entries => approach(entries.at(-1)!.isIntersecting), { root: root.current, rootMargin: '80% 0px' })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [root])
  useEffect(() => {
    if (!near) return
    const holder = box.current!, stop = new AbortController(), { signal } = stop
    const text = document.createElement('div')
    let canvas: HTMLCanvasElement | undefined
    text.className = 'textLayer'
    fail(false)
    void (async () => {
      const size = await sheets.size(number), width = size.width * scale
      if (signal.aborted) return
      measure(size)
      holder.replaceChildren(text)
      // Sharp on dense screens, within what a phone can hold in one canvas.
      const ratio = Math.min(devicePixelRatio || 1, Math.sqrt(8e6 / (width * size.height * scale)))
      await Promise.all([
        sheets.draw(number, width, ratio, signal).then(drawn => { if (!signal.aborted) holder.insertBefore(canvas = drawn, text) }),
        sheets.words(number, width, text, signal),
      ])
    })().catch(() => { if (!signal.aborted) fail(true) })
    return () => {
      stop.abort()
      holder.replaceChildren()
      if (canvas) canvas.width = 0
    }
  }, [sheets, number, scale, near])
  return <div className="ink-attach-page" data-failed={failed || undefined} aria-label={'第 ' + number + ' 页'} role="group"
    style={{ width: Math.floor(own.width * scale), height: Math.floor(own.height * scale), '--total-scale-factor': scale } as CSSProperties}>
    <div ref={box} />
  </div>
}

/** For reading: every page one under another, with zoom and words that can be copied. */
export function Pages({ sheets, name, page, turn }: { sheets: Sheets; name: string; page: number; turn: (page: number) => void }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [typed, type] = useState<string>()
  const { count, first } = sheets
  useEffect(() => {
    const observer = new ResizeObserver(entries => resize(Math.floor(entries[0].contentRect.width)))
    observer.observe(scroller.current!)
    return () => observer.disconnect()
  }, [])
  const scale = width ? Math.min(width / first.width, 1.8) * zoom : 0
  const pages = () => [...scroller.current!.children] as HTMLElement[]
  function go(number: number) {
    const next = Math.max(1, Math.min(count, Math.round(number) || 1))
    turn(next)
    scroller.current!.scrollTo({ top: pages()[next - 1].offsetTop - 10 })
  }
  // It opens at the page the stack was showing.
  const ready = scale > 0
  useEffect(() => { if (ready) go(page) }, [ready])
  function scrolled() {
    const middle = scroller.current!.scrollTop + scroller.current!.clientHeight / 3
    turn(Math.max(1, pages().findLastIndex(node => node.offsetTop <= middle) + 1))
  }
  return <div className="ink-attach-pdf">
    <div className="ink-attach-tools" role="toolbar" aria-label="翻页和缩放">
      <button type="button" aria-label="上一页" title="上一页" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft size={16} /></button>
      <form onSubmit={event => { event.preventDefault(); if (typed !== undefined) go(Number(typed)); type(undefined) }}>
        <input aria-label="页码" inputMode="numeric" value={typed ?? page} onChange={event => type(event.target.value)} onBlur={() => type(undefined)}
          onFocus={event => event.target.select()} /> / {count}
      </form>
      <button type="button" aria-label="下一页" title="下一页" disabled={page >= count} onClick={() => go(page + 1)}><ChevronRight size={16} /></button>
      <span />
      <button type="button" aria-label="缩小" title="缩小" disabled={zoom <= .5} onClick={() => setZoom(value => value / 1.25)}><ZoomOut size={16} /></button>
      <button type="button" title="适合宽度" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
      <button type="button" aria-label="放大" title="放大" disabled={zoom >= 3} onClick={() => setZoom(value => value * 1.25)}><ZoomIn size={16} /></button>
    </div>
    <div className="ink-attach-pages" ref={scroller} tabIndex={0} role="region" aria-label={name + ' 的页面'} onScroll={scrolled}>
      {ready && Array.from({ length: count }, (_, index) => <Page key={index} sheets={sheets} number={index + 1} scale={scale} root={scroller} />)}
    </div>
  </div>
}
