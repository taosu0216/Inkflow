import { useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Heading } from '../shell/Sheet'

function scrollerOf(node: HTMLElement | null) {
  for (let at = node?.parentElement; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at
  return document.scrollingElement as HTMLElement
}

/** A second level in place of a list: Escape and the title lead back, to the same place and the same row. */
export function useLevels(list: RefObject<HTMLDivElement | null>) {
  const [open, show] = useState<string>()
  const [moved, move] = useState(false)
  const [height, measure] = useState(0)
  const from = useRef<{ key: string; top: number }>(undefined)
  const heading = useContext(Heading)

  function enter(key: string) {
    // From one page to another, such as to a further account, the list's place is the one already kept.
    const listed = !!list.current?.offsetHeight
    from.current = { key, top: listed ? scrollerOf(list.current).scrollTop : from.current?.top ?? 0 }
    // The page is at least as tall as the list it replaces, so the window does not shrink under the pointer.
    if (listed) measure(list.current!.offsetHeight)
    move(true)
    show(key)
  }
  const back = () => show(undefined)

  useLayoutEffect(() => {
    const scroller = scrollerOf(list.current)
    if (open) {
      // Inside a panel the page starts at its top. On a page of its own it only has to be in sight.
      if (heading) scroller.scrollTop = 0
      else list.current?.parentElement?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (!from.current) return
    scroller.scrollTop = from.current.top
    list.current?.querySelector<HTMLElement>('[data-page="' + CSS.escape(from.current.key) + '"]')?.focus({ preventScroll: true })
  }, [open])
  useEffect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      // Answered here, so the panel around it stays open.
      event.preventDefault()
      back()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [open])

  return { open, moved, height, enter, back, heading }
}
