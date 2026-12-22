import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

/** What a sidebar row opens. Closing gives the keyboard back to whatever opened it. */
export function Sheet({ title, right, hidden, close, children }: { title: string; /** Below the buttons in the top right corner, where it was opened. */ right?: boolean; hidden?: boolean; close: () => void; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null), origin = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (!content.current?.closest('.if-sheet')?.contains(document.activeElement)) origin.current = document.activeElement
    content.current?.scrollTo(0, 0)
    if (!content.current?.contains(document.activeElement)) content.current?.focus({ preventScroll: true })
  }, [title])
  useLayoutEffect(() => () => {
    const from = origin.current as HTMLElement | null
    // The row may be gone by now, with the drawer or with the public link. What holds the rows stands in for it.
    const back = from?.isConnected && from !== document.body ? from : document.querySelector<HTMLElement>('.if-open') ?? document.querySelector<HTMLElement>('.if-side')
    back?.focus({ preventScroll: true })
  }, [])
  return <section className="if-sheet" data-right={right || undefined} role="dialog" aria-labelledby="if-title" style={{ visibility: hidden ? 'hidden' : undefined }}>
    <header className="if-head"><h2 id="if-title">{title}</h2>
      <button className="if-icon" onClick={close} aria-label="关闭面板"><X size={18} strokeWidth={1.75} /></button></header>
    <div className="if-content" ref={content} tabIndex={-1}>{children}</div>
  </section>
}
