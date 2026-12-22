import { useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react'
import { createPortal } from 'react-dom'

/** A small window beside `anchor`, kept inside the editor. It follows the anchor as the page scrolls. */
export function Popup({ anchor, host, above, side, clear, style, ...props }: HTMLAttributes<HTMLDivElement> & {
  anchor: Element | null; host: HTMLElement | null; above?: boolean; side?: 'end'
  /** A window already over the anchor, which this one must not cover when it goes there too. */
  clear?: Element | null
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, set] = useState<{ left: number; top: number }>()
  const [, tick] = useState(0)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !host || !anchor?.isConnected) return
    const frame = host.getBoundingClientRect(), box = anchor.getBoundingClientRect()
    const width = node.offsetWidth, height = node.offsetHeight
    const top0 = Math.min(box.top, clear?.getBoundingClientRect().top ?? box.top)
    const over = top0 - frame.top - height - 6, under = box.bottom - frame.top + 6
    // The top bar covers the first stretch of the frame.
    const fitsOver = over >= 56, fitsUnder = under + height <= frame.height - 8
    const top = (above ? fitsOver || !fitsUnder : !fitsUnder && fitsOver) ? over : under
    const left = side === 'end' ? box.right - frame.left - width : box.left - frame.left
    const next = { left: Math.round(Math.max(8, Math.min(left, frame.width - width - 8))), top: Math.round(Math.max(8, Math.min(top, frame.height - height - 8))) }
    if (next.left !== place?.left || next.top !== place.top) set(next)
  })
  useLayoutEffect(() => {
    const again = () => tick(count => count + 1)
    const grown = new ResizeObserver(again)
    if (ref.current) grown.observe(ref.current)
    window.addEventListener('scroll', again, true)
    window.addEventListener('resize', again)
    return () => { grown.disconnect(); window.removeEventListener('scroll', again, true); window.removeEventListener('resize', again) }
  }, [host])
  // Unseen until placed, but not hidden: a field inside has to take the keyboard at once.
  return host ? createPortal(<div ref={ref} {...props} style={{ ...style, ...(place ?? { left: 0, top: 0, opacity: 0 }) }} />, host) : null
}
