import { useRef, useState } from 'react'
import { allowedStyle } from '../../src/edit'
import { hex } from './color'
import type { Detail, Ref, Step } from './reports'

/** What has been tried on one element. Nothing here has touched the work yet. */
export type Change = { before: string; after: string }
export type Item = Ref & {
  name: string; words: string
  /** Where the element stood when first picked, and its address if it has one, to find it in the source. */
  trail: Step[]; link: string
  /** Every element built the same way takes the values too. */
  all: boolean; count: number
  /** How wide the page was while trying, since a value can suit one width only. */
  width: number
  css: Record<string, Change>
  /** Runs of words, numbered among the element's own. */
  runs: Record<number, Change>
}
export const changed = (item: Item) => Object.keys(item.css).length > 0 || Object.keys(item.runs).length > 0

export const forPage = (items: Item[]) => items.filter(changed).map(({ selector, said, all, css, runs }) => ({
  selector, said, all,
  css: Object.entries(css).map(([name, { after }]) => [name, after] as const).filter(([name, value]) => allowedStyle(name, value)),
  words: Object.entries(runs).map(([index, { after }]) => [Number(index), after] as const),
}))

const round = (n: number, places = 2) => Number(n.toFixed(places))
const px = (value = '') => round(parseFloat(value) || 0) + 'px'

/** A computed value in the shape a change is written in, so before and after can be compared. */
export function current(property: string, { style, box }: Detail): string {
  const value = style[property] ?? ''
  if (property === 'line-height') return value === 'normal' ? 'normal' : String(round((parseFloat(value) || 0) / (parseFloat(style['font-size']!) || 16)))
  if (property === 'letter-spacing') return round((parseFloat(value) || 0) / (parseFloat(style['font-size']!) || 16), 3) + 'em'
  if (property === 'text-align') return value === 'start' ? 'left' : value === 'end' ? 'right' : value
  if (/color$/.test(property)) return hex(style[property === 'border-color' ? 'border-top-color' : property] ?? 'transparent')
  if (property === 'width' || property === 'height') return value === 'auto' || !value ? px(String(property === 'width' ? box.w : box.h)) : px(value)
  if (property === 'border-radius') {
    const corner = style['border-top-left-radius'] ?? ''
    return corner.endsWith('%') ? corner : px(corner)
  }
  if (property === 'border-width') return px(style['border-top-width'])
  if (property === 'border-style') return style['border-top-style'] ?? 'none'
  if (/^(padding|margin)-|gap$/.test(property)) return px(value)
  if (property === 'translate') {
    if (!value || value === 'none') return 'none'
    const [x, y] = value.split(' ')
    return Math.round(parseFloat(x!) || 0) + 'px ' + Math.round(parseFloat(y ?? '0') || 0) + 'px'
  }
  return value
}

type History = { now: Item[]; past: Item[][]; future: Item[][] }

/** The list being tried, with undo. Changes made in one gesture, such as one drag, are one step. */
export function useTrials() {
  const [history, set] = useState<History>({ now: [], past: [], future: [] })
  const gesture = useRef({ tag: '', at: 0 })
  function change(tag: string, edit: (items: Item[]) => Item[]) {
    const now = Date.now(), same = gesture.current.tag === tag && now - gesture.current.at < 1000
    gesture.current = { tag, at: now }
    set(({ now: items, past, future }) => {
      const next = edit(items)
      if (JSON.stringify(next) === JSON.stringify(items)) return { now: items, past, future }
      return { now: next, past: same && past.length ? past : [...past, items].slice(-100), future: [] }
    })
  }
  function travel(back: boolean) {
    gesture.current = { tag: '', at: 0 }
    set(({ now, past, future }) => {
      const from = [...back ? past : future], here = JSON.stringify(now)
      let next = from.pop()
      // A gesture that ended where it began is not a step.
      while (next && JSON.stringify(next) === here) next = from.pop()
      if (!next) return { now, past, future }
      const to = [...back ? future : past, now]
      return back ? { now: next, past: from, future: to } : { now: next, past: to, future: from }
    })
  }
  return {
    items: history.now, change,
    /** Ends the gesture, so the next change is its own step. */
    settle: () => { gesture.current = { tag: '', at: 0 } },
    undo: () => travel(true), redo: () => travel(false),
    canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    /** What is now in the source is no longer on trial, and a saved version is not undone from here. */
    saved: (selectors: string[]) => {
      gesture.current = { tag: '', at: 0 }
      set(({ now }) => ({ now: now.filter(item => changed(item) && !selectors.includes(item.selector)), past: [], future: [] }))
    },
  }
}
