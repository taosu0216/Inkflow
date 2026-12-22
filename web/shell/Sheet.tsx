import { createContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, X } from 'lucide-react'

/** A second level inside a panel: its name takes the panel's title, with the way back beside it. */
export const Heading = createContext<((page?: { name: string; back: () => void }) => void) | null>(null)

/** A panel over the work. What is about this work hangs under the buttons on the right. What is about the whole space opens in the middle. Closing gives the keyboard back to whatever opened it. */
export function Sheet({ title, center, hidden, close, children }: { title: string; center?: boolean; hidden?: boolean; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), content = useRef<HTMLDivElement>(null), origin = useRef<Element | null>(null)
  const [page, open] = useState<{ name: string; back: () => void }>()
  // In the middle it takes the whole page, so the work behind it waits.
  useLayoutEffect(() => {
    const node = box.current!
    origin.current ??= document.activeElement
    if (center) node.showModal(); else node.show()
    return () => node.close()
  }, [center])
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0)
    if (!content.current?.querySelector('[autofocus]') && !content.current?.contains(document.activeElement)) content.current?.focus({ preventScroll: true })
  }, [title])
  useLayoutEffect(() => () => {
    const from = origin.current as HTMLElement | null
    // The row may be gone by now, with the drawer or with the public link. What holds the rows stands in for it.
    const back = from?.isConnected && from !== document.body ? from : document.querySelector<HTMLElement>('.if-open') ?? document.querySelector<HTMLElement>('.if-side')
    back?.focus({ preventScroll: true })
  }, [])
  return <dialog ref={box} className="if-sheet" data-center={center || undefined} aria-labelledby="if-title" style={{ visibility: hidden ? 'hidden' : undefined }}
    onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); close() }} onPointerDown={event => { if (center && event.target === event.currentTarget) close() }}>
    <header className="if-head"><h2 id="if-title">{page ? <button type="button" className="if-back" autoFocus onClick={page.back}>
      <ChevronLeft size={18} strokeWidth={1.75} aria-hidden="true" /><span>{page.name}</span></button> : title}</h2>
      <button className="if-icon" onClick={close} aria-label="关闭面板"><X size={18} strokeWidth={1.75} /></button></header>
    <div className="if-content" ref={content} tabIndex={-1}><Heading.Provider value={open}>{children}</Heading.Provider></div>
  </dialog>
}
