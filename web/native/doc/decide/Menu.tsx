import { useEffect, useRef, useState, type ReactNode } from 'react'

/** A button with a short list under it. Arrows move, Esc closes and gives the focus back. */
export function Menu({ label, children, items }: { label: string; children: ReactNode
  /** With `chosen` the items are choices of one thing. Without it each does something. */
  items: { title: string; chosen?: boolean; run: () => void }[] }) {
  const [open, show] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const button = () => root.current!.querySelector('button')!
  useEffect(() => {
    if (!open) return
    const list = root.current!.querySelectorAll<HTMLElement>('[role^="menuitem"]')
    ;(Array.from(list).find(item => item.getAttribute('aria-checked') === 'true') ?? list[0])?.focus()
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) show(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return <span ref={root} className="ink-drop" onKeyDown={event => {
    if (!open) return
    event.stopPropagation()
    if (event.key === 'Escape' || event.key === 'Tab') { show(false); button().focus() }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const list = [...event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
    list[(list.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus()
  }}>
    <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => show(!open)}>{children}</button>
    {open && <span className="ink-menu" role="menu" aria-label={label}>{items.map(item =>
      <button type="button" key={item.title} role={item.chosen === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.chosen} className="ink-item"
        onClick={() => { show(false); item.run() }}><span>{item.title}</span></button>)}</span>}
  </span>
}
