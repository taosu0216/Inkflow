import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'

const items = 'button:not(:disabled), a[href], input'

/**
 * A small list by the button that opened it, above everything, so a scrolling list never cuts it off.
 * It closes on Escape, on a press elsewhere, when the list under it scrolls and once something is chosen.
 */
export function Popover({ anchor, close, label, beside, role = 'menu', children }: {
  anchor: RefObject<HTMLElement | null>
  close: () => void
  label: string
  /** To the right of the button, for the narrow strip. */
  beside?: boolean
  role?: 'menu' | 'group'
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef(close)
  latest.current = close
  useLayoutEffect(() => {
    const list = box.current!, from = anchor.current?.getBoundingClientRect()
    if (!from) return
    const width = list.offsetWidth, height = list.offsetHeight, below = from.bottom + 5
    list.style.left = (beside ? from.right + 8 : Math.max(8, Math.min(from.left, innerWidth - width - 8))) + 'px'
    list.style.top = (beside ? Math.max(8, Math.min(from.top, innerHeight - height - 8))
      : below + height <= innerHeight - 8 ? below : Math.max(8, from.top - height - 5)) + 'px'
    // What was chosen may have replaced the list with another one. The keyboard stays in it.
    if (!list.contains(document.activeElement)) (list.querySelector<HTMLElement>(items) ?? list).focus({ preventScroll: true })
  })
  useEffect(() => {
    const wide = innerWidth
    const elsewhere = (event: Event) => {
      const at = event.target as Node
      if (!box.current?.contains(at) && !(event.type === 'pointerdown' && anchor.current?.contains(at))) latest.current()
    }
    // A phone keyboard changes only the height.
    const resized = () => { if (innerWidth !== wide) latest.current() }
    document.addEventListener('pointerdown', elsewhere)
    document.addEventListener('scroll', elsewhere, true)
    addEventListener('resize', resized)
    return () => {
      document.removeEventListener('pointerdown', elsewhere)
      document.removeEventListener('scroll', elsewhere, true)
      removeEventListener('resize', resized)
    }
  }, [])
  const back = () => { anchor.current?.focus(); latest.current() }
  function press(event: KeyboardEvent) {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); return back() }
    // Tab goes on from the button, as if the list had never been there.
    if (event.key === 'Tab') return back()
    if (event.target instanceof HTMLInputElement) return
    const all = [...box.current!.querySelectorAll<HTMLElement>(items)], at = all.indexOf(document.activeElement as HTMLElement)
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    all[(next + all.length) % all.length]?.focus()
  }
  return <div ref={box} className="is-menu" role={role} aria-label={label} tabIndex={-1} onKeyDown={press}>{children}</div>
}
