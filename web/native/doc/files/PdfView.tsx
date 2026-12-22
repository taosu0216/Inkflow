import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react'
// The legacy build also runs in browsers a few years old.
import { getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { Address } from './address'
import { Missing } from './Media'

GlobalWorkerOptions.workerSrc = worker
// Character maps and stand-in fonts come from this site. A reader's PDF is never reported to another one.
const local = { cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/fonts/', wasmUrl: '/pdfjs/wasm/', iccUrl: '/pdfjs/iccs/' }
type Size = { width: number; height: number }

const reasons: Record<string, string> = {
  PasswordException: '这个 PDF 设了密码，页面里打不开。请下载后用阅读器打开。',
  InvalidPDFException: '这个 PDF 已经损坏，无法显示。可以下载后用其他阅读器试试。',
}

function usePdf(address: Address) {
  const [state, set] = useState<{ pdf?: PDFDocumentProxy; base?: Size; problem?: string }>({})
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true, task: ReturnType<typeof getDocument> | undefined
    set({})
    address().then(async url => {
      if (!current) return
      // Only the parts being looked at are fetched.
      task = getDocument({ url, ...local, disableAutoFetch: true, disableStream: true, rangeChunkSize: 256 * 1024 })
      const pdf = await task.promise
      const base = (await pdf.getPage(1)).getViewport({ scale: 1 })
      if (current) set({ pdf, base })
    }).catch((error: Error) => { if (current) set({ problem: reasons[error.name] ?? 'PDF 读取失败。请重试，或下载后打开。' }) })
    return () => { current = false; void task?.destroy() }
  }, [address, attempt])
  return { ...state, retry: () => retry(value => value + 1) }
}

/** Draws while it is near the visible part, and lets the picture go again after, so a long file stays light. */
function Page({ pdf, number, scale, base, root }: { pdf: PDFDocumentProxy; number: number; scale: number; base: Size; root: RefObject<HTMLDivElement | null> }) {
  const box = useRef<HTMLDivElement>(null)
  const [near, approach] = useState(false)
  const [own, measure] = useState<Size>(base)
  const [failed, fail] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(entries => approach(entries.at(-1)!.isIntersecting), { root: root.current, rootMargin: '80% 0px' })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [root])
  useEffect(() => {
    if (!near) return
    const holder = box.current!
    let current = true, drawing: RenderTask | undefined, words: TextLayer | undefined
    const canvas = document.createElement('canvas'), text = document.createElement('div')
    text.className = 'textLayer'
    fail(false)
    pdf.getPage(number).then(page => {
      if (!current) return
      const viewport = page.getViewport({ scale })
      measure(page.getViewport({ scale: 1 }))
      // Sharp on dense screens, within what a phone can hold in one canvas.
      const ratio = Math.min(devicePixelRatio || 1, Math.sqrt(8e6 / (viewport.width * viewport.height)))
      canvas.width = Math.floor(viewport.width * ratio)
      canvas.height = Math.floor(viewport.height * ratio)
      holder.replaceChildren(canvas, text)
      drawing = page.render({ canvas, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] })
      words = new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport })
      return Promise.all([drawing.promise, words.render()])
    }).catch((error: Error) => { if (current && error.name !== 'RenderingCancelledException') fail(true) })
    return () => {
      current = false
      drawing?.cancel()
      words?.cancel()
      holder.replaceChildren()
      canvas.width = 0
    }
  }, [pdf, number, scale, near])
  return <div className="ink-attach-page" data-failed={failed || undefined} aria-label={'第 ' + number + ' 页'} role="group"
    style={{ width: Math.floor(own.width * scale), height: Math.floor(own.height * scale), '--total-scale-factor': scale } as CSSProperties}>
    <div ref={box} />
  </div>
}

function Pages({ pdf, base, name }: { pdf: PDFDocumentProxy; base: Size; name: string }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [page, at] = useState(1)
  const [typed, type] = useState<string>()
  useEffect(() => {
    const observer = new ResizeObserver(entries => resize(Math.floor(entries[0].contentRect.width)))
    observer.observe(scroller.current!)
    return () => observer.disconnect()
  }, [])
  const scale = width ? Math.min(width / base.width, 1.8) * zoom : 0
  const pages = () => [...scroller.current!.children] as HTMLElement[]
  function go(number: number) {
    const next = Math.max(1, Math.min(pdf.numPages, Math.round(number) || 1))
    at(next)
    scroller.current!.scrollTo({ top: pages()[next - 1].offsetTop - 10 })
  }
  function scrolled() {
    const middle = scroller.current!.scrollTop + scroller.current!.clientHeight / 3
    at(Math.max(1, pages().findLastIndex(node => node.offsetTop <= middle) + 1))
  }
  return <div className="ink-attach-pdf">
    <div className="ink-attach-tools" role="toolbar" aria-label="PDF 工具">
      <button type="button" aria-label="上一页" title="上一页" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft size={16} /></button>
      <form onSubmit={event => { event.preventDefault(); if (typed !== undefined) go(Number(typed)); type(undefined) }}>
        <input aria-label="页码" inputMode="numeric" value={typed ?? page} onChange={event => type(event.target.value)} onBlur={() => type(undefined)}
          onFocus={event => event.target.select()} /> / {pdf.numPages}
      </form>
      <button type="button" aria-label="下一页" title="下一页" disabled={page >= pdf.numPages} onClick={() => go(page + 1)}><ChevronRight size={16} /></button>
      <span />
      <button type="button" aria-label="缩小" title="缩小" disabled={zoom <= .5} onClick={() => setZoom(value => value / 1.25)}><ZoomOut size={16} /></button>
      <button type="button" title="适合宽度" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
      <button type="button" aria-label="放大" title="放大" disabled={zoom >= 3} onClick={() => setZoom(value => value * 1.25)}><ZoomIn size={16} /></button>
    </div>
    <div className="ink-attach-pages" ref={scroller} tabIndex={0} role="region" aria-label={name + ' 的页面'} onScroll={scrolled}>
      {scale > 0 && Array.from({ length: pdf.numPages }, (_, index) => <Page key={index} pdf={pdf} number={index + 1} scale={scale} base={base} root={scroller} />)}
    </div>
  </div>
}

export default function PdfView({ name, address }: { name: string; address: Address }) {
  const { pdf, base, problem, retry } = usePdf(address)
  if (problem) return <><Missing>{problem}</Missing><p className="ink-attach-retry"><button type="button" onClick={retry}>重试</button></p></>
  return pdf && base ? <Pages pdf={pdf} base={base} name={name} /> : <Missing>正在打开 PDF…</Missing>
}
