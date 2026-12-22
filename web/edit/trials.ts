import { useRef, useState } from 'react'
import { allowedStyle, editProperty, sequence, shadows, type EditValue } from '../../src/edit'
import { hex } from './color'
import { hash } from './hash'
import type { Detail, Ref } from './reports'
import type { SharedEdits, Write } from './shared'

/** One property or run of words being tried: from what, to what, and by whom. */
export type Change = { before: string; after: string; shown?: string; by?: string; mine?: boolean; sent?: boolean; round?: number; local?: boolean }
/** What has been tried on one element. Nothing here has touched the work yet. */
export type Item = Ref & {
  key: string
  name: string; tag: string; classes: string
  /** Where the element stood when first picked, and its address if it has one, to find it in the source. */
  trail: EditValue['tr']; link: string
  component?: string
  /** The page of a package it is on. */
  page?: string
  /** Every element built the same way takes the values too. */
  all: boolean; count: number
  /** How wide the page was while trying, since a value can suit one width only. */
  width: number
  css: Record<string, Change>
  /** Runs of words, numbered among the element's own. `before` is a fingerprint and `shown` their start. */
  runs: Record<number, Change>
}
export const changed = (item: Item) => Object.keys(item.css).length > 0 || Object.keys(item.runs).length > 0
export const changes = (item: Item) => [
  ...Object.entries(item.css).map(([property, change]) => [property, change] as const),
  ...Object.entries(item.runs).map(([index, change]) => ['text-' + index, change] as const),
]
export const targets = (item: Item, only: (change: Change) => boolean = () => true) =>
  changes(item).filter(([, change]) => only(change)).map(([property]) => item.key + '/' + property)
/** The same element with only some of its changes. */
export const narrowed = (item: Item, only: (change: Change) => boolean): Item => ({ ...item,
  css: Object.fromEntries(Object.entries(item.css).filter(([, change]) => only(change))),
  runs: Object.fromEntries(Object.entries(item.runs).filter(([, change]) => only(change))) })
export const keyFor = (selector: string, page = '') => 'e' + hash(page + '\n' + selector) + hash(selector + '\n' + page)

/** What the page is told. `picture` gives the bytes behind a stored address. */
export const forPage = (items: Item[], picture: (src: string) => string | undefined) => items.filter(changed).map(({ selector, said, all, css, runs }) => ({
  selector, said, all,
  css: Object.entries(css).map(([name, { after }]) => [name, after] as const).filter(([name, value]) => allowedStyle(name, value)),
  words: Object.entries(runs).map(([index, { after }]) => [Number(index), after] as const),
  src: css.src && picture(css.src.after),
  order: css.sequence && sequence(css.sequence.after),
}))

const round = (n: number, places = 2) => Number(n.toFixed(places))
const px = (value = '') => round(parseFloat(value) || 0) + 'px'

/** A computed value in the shape a change is written in, so before and after can be compared. */
export function current(property: string, { style, box }: Detail): string {
  const value = style[property] ?? ''
  if (property === 'line-height') return value === 'normal' ? 'normal' : String(round((parseFloat(value) || 0) / (parseFloat(style['font-size']!) || 16)))
  if (property === 'letter-spacing') return round((parseFloat(value) || 0) / (parseFloat(style['font-size']!) || 16), 3) + 'em'
  // A shadow of the page's own is only known to be some shadow.
  if (property === 'box-shadow') {
    if (!value || value === 'none') return 'none'
    return /0\.1[12]\d*\) 0px 1px 3px/.test(value) ? shadows.small : /0\.1[45]\d*\) 0px 4px 12px/.test(value) ? shadows.medium
      : /0\.(2|19)\d*\) 0px 12px 32px/.test(value) ? shadows.large : 'custom'
  }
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

export const onPage = (item: Item, page: string) => (item.page ?? '') === page

/** The shared entries, one per property, read back as one record per element. */
function grouped(shared: SharedEdits) {
  const items = new Map<string, Item>()
  for (const [target, { value, author, mine, round: handed, local }] of shared.entries) {
    const [key, property] = target.split('/') as [string, string]
    let item = items.get(key)
    if (!item) items.set(key, item = { key, selector: value.s, said: value.t, name: value.n, tag: value.g, classes: value.c, trail: value.tr, link: value.l,
      component: value.m, page: value.pg, all: false, count: value.k, width: value.w, css: {}, runs: {} })
    if (value.all) item.all = true
    const change: Change = { before: value.b, after: value.a, shown: value.bs, by: author, mine, sent: handed !== undefined, round: handed, local }
    if (value.p === 'text') item.runs[value.i!] = change
    else item.css[property] = change
  }
  return items
}

/** And back again, as they are stored. */
function values(items: Item[]) {
  const all = new Map<string, EditValue>()
  for (const item of items) {
    const base = { s: item.selector, t: item.said, n: item.name, g: item.tag, c: item.classes, tr: item.trail, l: item.link, k: item.count, w: item.width,
      ...item.all && { all: true }, ...item.component && { m: item.component }, ...item.page && { pg: item.page } }
    for (const [property, { before, after, shown }] of Object.entries(item.css)) all.set(item.key + '/' + property, { ...base, p: property, b: before, a: after, ...shown !== undefined && { bs: shown } })
    for (const [index, { before, after, shown }] of Object.entries(item.runs)) {
      const value: EditValue = { ...base, p: 'text', i: Number(index), b: before, bs: shown ?? '', a: after }
      all.set(item.key + '/' + editProperty(value), value)
    }
  }
  return all
}

const same = (a: EditValue | null | undefined, b: EditValue | null | undefined) => a?.a === b?.a && a?.b === b?.b && !!a?.all === !!b?.all && !a === !b
type Step = Map<string, { was: EditValue | null; now: EditValue | null }>
type History = { past: Step[]; future: Step[] }

/** The list being tried on one page, with undo. Changes made in one gesture, such as one drag, are one step. */
export function useTrials(shared: SharedEdits, page: string) {
  const [history, set] = useState<History>({ past: [], future: [] })
  // "All alike" chosen before anything was changed has nothing to be stored with yet.
  const [chosen, choose] = useState(new Map<string, Item>())
  const gesture = useRef({ tag: '', at: 0 })
  const stored = grouped(shared)
  const items = [...stored.values(), ...[...chosen.values()].filter(item => !stored.has(item.key))]

  function change(tag: string, edit: (items: Item[]) => Item[]) {
    const now = Date.now(), again = gesture.current.tag === tag && now - gesture.current.at < 1000
    gesture.current = { tag, at: now }
    const next = edit(items), before = values(items), after = values(next)
    choose(new Map(next.filter(item => item.all && !changed(item)).map(item => [item.key, item])))
    const step: Step = new Map()
    // Only what differs is written, so a change keeps its author until someone changes that very property.
    for (const target of new Set([...before.keys(), ...after.keys()])) {
      const was = before.get(target) ?? null, to = after.get(target) ?? null
      if (!same(was, to)) step.set(target, { was, now: to })
    }
    if (!step.size) return
    shared.write([...step].map(([target, { now }]) => [target, now] as Write))
    set(({ past }) => {
      const last = again ? past.at(-1) : undefined
      if (!last) return { past: [...past, step].slice(-100), future: [] }
      const merged: Step = new Map(last)
      for (const [target, value] of step) merged.set(target, { was: merged.get(target)?.was ?? value.was, now: value.now })
      return { past: [...past.slice(0, -1), merged], future: [] }
    })
  }
  function travel(back: boolean) {
    gesture.current = { tag: '', at: 0 }
    const from = [...back ? history.past : history.future]
    while (from.length) {
      const step = from.pop()!
      // Another page of a package is out of sight, so its steps are passed over.
      if ([...step.values()].every(({ was, now }) => ((now ?? was)!.pg ?? '') !== page)) continue
      // A place someone else has changed since is theirs now.
      const writes = [...step].filter(([target, { was, now }]) => same(shared.entries.get(target)?.value, back ? now : was))
        .map(([target, { was, now }]) => [target, back ? was : now] as Write).filter(([target, value]) => !same(shared.entries.get(target)?.value, value))
      if (!writes.length) continue
      shared.write(writes)
      set(back ? { past: from, future: [...history.future, step] } : { past: [...history.past, step], future: from })
      return
    }
    set(back ? { past: [], future: history.future } : { past: history.past, future: [] })
  }
  return {
    items, here: items.filter(item => onPage(item, page)), change,
    /** Ends the gesture, so the next change is its own step. */
    settle: () => { gesture.current = { tag: '', at: 0 } },
    undo: () => travel(true), redo: () => travel(false),
    canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    /** Takes changes off the trial: written into the source, or thrown away. A saved version is not undone from here. */
    drop(gone: string[], forget = false) {
      gesture.current = { tag: '', at: 0 }
      choose(new Map())
      shared.write(gone.map(target => [target, null]))
      if (forget) set({ past: [], future: [] })
    },
  }
}
