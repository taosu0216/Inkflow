import { useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import type { Awareness } from 'y-protocols/awareness'
import { placeMenu } from '../action'
import { DocumentContext } from '../blocks'

/** A small menu or picker beside what opened it. It lives outside the table, which would clip it. */
export function Pop({ anchor, label, close, children, role = 'menu' }: { anchor: HTMLElement; label: string; close: () => void; children: ReactNode; role?: 'menu' | 'dialog' }) {
  const box = useRef<HTMLDivElement>(null)
  const host = anchor.closest<HTMLElement>('.ink-native') ?? document.body
  const [place, setPlace] = useState<{ left: number; top: number }>()
  useLayoutEffect(() => {
    const node = box.current!
    const next = placeMenu(anchor.getBoundingClientRect(), host.getBoundingClientRect(), { width: node.offsetWidth, height: node.offsetHeight })
    if (next.left !== place?.left || next.top !== place.top) setPlace(next)
  })
  // The place is only known on the second pass, and nothing hidden can take the keyboard.
  useLayoutEffect(() => {
    if (place && !box.current!.contains(document.activeElement)) box.current!.querySelector<HTMLElement>('[data-autofocus],input,button:not(:disabled)')?.focus({ preventScroll: true })
  }, [!!place])
  const shut = useRef(close)
  shut.current = close
  useEffect(() => {
    const outside = (event: Event) => { if (!box.current?.contains(event.target as Node) && !anchor.contains(event.target as Node)) shut.current() }
    const page = anchor.closest('.ink-page'), scrolled = () => shut.current()
    document.addEventListener('pointerdown', outside, true)
    page?.addEventListener('scroll', scrolled)
    return () => { document.removeEventListener('pointerdown', outside, true); page?.removeEventListener('scroll', scrolled) }
  }, [anchor])
  function key(event: KeyboardEvent) {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); close(); anchor.focus(); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const items = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input')]
    if (!items.length || (event.target as HTMLElement).closest('[role="grid"]')) return
    event.preventDefault()
    const at = items.indexOf(document.activeElement as HTMLElement)
    items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus()
  }
  return createPortal(<div ref={box} className="ink-menu ink-pop" role={role} aria-label={label} style={place ?? { top: 0, left: 0, opacity: 0 }} onKeyDown={key}
    onPaste={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}>{children}</div>, host)
}

/** A button that opens a menu beside itself. */
export function Menu({ label, className, face, children, data }: { label: string; className?: string; face: ReactNode; children: (close: () => void) => ReactNode; data?: Record<string, string | number> }) {
  const [anchor, open] = useState<HTMLElement>()
  const button = useRef<HTMLButtonElement>(null)
  const close = () => { open(undefined); button.current?.focus({ preventScroll: true }) }
  return <>
    <button ref={button} type="button" {...data} className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={!!anchor}
      onClick={event => open(anchor ? undefined : event.currentTarget)}>{face}</button>
    {anchor && <Pop anchor={anchor} label={label} close={() => open(undefined)}>{children(close)}</Pop>}
  </>
}

/* ---- typing in a cell ---- */

type TextProps = {
  value: string
  label: string
  /** Stores what was typed. A sentence comes back when it does not fit, and nothing is stored. */
  commit: (text: string) => string | void
  placeholder?: string
  numeric?: boolean
  long?: boolean
  max?: number
  /** Wait until the person leaves, for values that are announced to others one by one. */
  whole?: boolean
  complain?: (problem: string) => void
  data?: Record<string, string | number>
}

/** What is typed stays on screen as typed, and reaches the others a moment after the person pauses. */
export function TextCell({ value, label, commit, placeholder, numeric, long, max = 500, whole, complain, data }: TextProps) {
  const [draft, write] = useState<string>()
  const [bad, warn] = useState('')
  const waiting = useRef<number>(undefined), pending = useRef<string>(undefined), composing = useRef(false)
  const latest = useRef(commit)
  latest.current = commit
  const flush = () => {
    clearTimeout(waiting.current)
    const text = pending.current
    if (text === undefined) return
    const problem = latest.current(text) || ''
    warn(problem)
    if (!problem) pending.current = undefined
  }
  const schedule = () => {
    clearTimeout(waiting.current)
    if (!whole) waiting.current = window.setTimeout(flush, 400)
  }
  // Someone else changed it while nothing of ours is on its way, so theirs is what to show.
  useEffect(() => { if (pending.current === undefined) write(undefined) }, [value])
  useEffect(() => () => clearTimeout(waiting.current), [])
  const shared = {
    ...data, 'aria-label': label, 'aria-invalid': !!bad || undefined, title: bad || undefined, placeholder, maxLength: max, value: draft ?? value,
    onChange: (event: { target: { value: string } }) => {
      write(event.target.value)
      pending.current = event.target.value
      warn('')
      complain?.('')
      if (!composing.current) schedule()
    },
    // Half-typed pinyin is nobody's business.
    onCompositionStart: () => { composing.current = true; clearTimeout(waiting.current) },
    onCompositionEnd: () => { composing.current = false; schedule() },
    onBlur: () => {
      flush()
      const problem = pending.current === undefined ? '' : latest.current(pending.current) || ''
      if (problem) complain?.(problem)
      pending.current = undefined
      warn('')
      write(undefined)
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.nativeEvent.isComposing) return
      // The grid moves on after this, so what was typed goes first.
      if (event.key === 'Enter' || event.key === 'Tab' || (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' || event.key === 'Backspace' && !(draft ?? value)) flush()
    },
  }
  return long ? <span className="ink-grow" data-value={(draft ?? value) || placeholder || ''}><textarea rows={1} {...shared} /></span>
    : <input {...shared} inputMode={numeric ? 'decimal' : undefined} />
}

/* ---- moving around ---- */

export type Grid = {
  rows: number
  columns: number
  /** Adds a row and returns once it is asked for. The grid then moves into it. */
  addRow?: () => void
  removeRow?: (row: number) => void
  emptyRow: (row: number) => boolean
  emptyAll: () => boolean
  removeBlock: () => void
}

export const textField = (target: EventTarget): target is HTMLInputElement | HTMLTextAreaElement =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement && target.type === 'text'

/** Puts the keyboard back in the text, on the block itself or just past it. */
export function leave(editor: Editor, pos: number, to: 'select' | 'before' | 'after') {
  const { state, view } = editor, node = state.doc.nodeAt(pos)
  if (!node) return
  const tr = state.tr, end = pos + node.nodeSize
  if (to === 'select') tr.setSelection(NodeSelection.create(tr.doc, pos))
  else if (to === 'before') tr.setSelection(TextSelection.near(tr.doc.resolve(pos), -1))
  else {
    if (!tr.doc.resolve(end).nodeAfter && editor.isEditable) tr.insert(end, state.schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.near(tr.doc.resolve(end), 1))
  }
  view.dispatch(tr.scrollIntoView())
  view.focus()
}

/** Keys for a grid whose controls carry data-r and data-c. Row -1 names the columns. */
export function useGrid(editor: Editor, pos: () => number | undefined, grid: Grid) {
  const root = useRef<HTMLDivElement>(null), next = useRef<[number, number]>(undefined)
  const go = (row: number, column: number) => {
    const target = root.current?.querySelector<HTMLElement>(`[data-r="${row}"][data-c="${column}"]`)
    if (!target) return false
    target.focus()
    if (textField(target)) target.setSelectionRange(target.value.length, target.value.length)
    return true
  }
  useLayoutEffect(() => { if (next.current && go(...next.current)) next.current = undefined })
  const addThenGo = (column: number) => { next.current = [grid.rows, column]; grid.addRow!() }

  function onKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement, at = pos()
    const command = event.metaKey || event.ctrlKey, handled = () => { event.preventDefault(); event.stopPropagation() }
    // The page's undo covers these words and buttons too. The browser's own would forget what others wrote.
    if (command && event.key.toLowerCase() === 'z') { handled(); if (event.shiftKey) editor.commands.redo(); else editor.commands.undo(); return }
    if (!target.dataset.r || event.nativeEvent.isComposing || event.keyCode === 229 || at === undefined) return
    const row = Number(target.dataset.r), column = Number(target.dataset.c), { key, shiftKey } = event
    const field = textField(target) ? target : undefined
    if (command || event.altKey) return
    if (key === 'Escape') { handled(); return leave(editor, at, 'select') }
    const start = !field || field.selectionStart === 0 && field.selectionEnd === 0
    const end = !field || field.selectionStart === field.value.length
    const down = (to: number) => {
      if (to < -1) return leave(editor, at, 'before')
      if (to >= grid.rows) return leave(editor, at, 'after')
      if (!go(to, column)) go(to, 0)
    }
    if (key === 'Tab') {
      let to = column + (shiftKey ? -1 : 1), line = row
      if (to >= grid.columns) { to = 0; line++ }
      if (to < 0) { to = grid.columns - 1; line-- }
      handled()
      if (line >= grid.rows) return grid.addRow ? addThenGo(0) : leave(editor, at, 'after')
      if (line < -1 || !go(line, to)) leave(editor, at, line < 0 ? 'before' : 'after')
    } else if (key === 'Enter' && field && !shiftKey) {
      handled()
      if (row === grid.rows - 1 && grid.addRow) addThenGo(column)
      else down(row + 1)
    } else if (key === 'ArrowDown' && !shiftKey && (!field || !field.value.slice(field.selectionEnd!).includes('\n'))) { handled(); down(row + 1) }
    else if (key === 'ArrowUp' && !shiftKey && (!field || !field.value.slice(0, field.selectionStart!).includes('\n'))) { handled(); down(row - 1) }
    else if (key === 'ArrowRight' && !shiftKey && end) { if (go(row, column + 1)) handled() }
    else if (key === 'ArrowLeft' && !shiftKey && start) { if (go(row, column - 1)) handled() }
    else if (key === 'Backspace' && field && !field.value) {
      // From the first place only, so that clearing a later row does not take the whole block with it.
      if (row <= 0 && column === 0 && grid.emptyAll()) { handled(); grid.removeBlock() }
      else if (row >= 0 && column === 0 && grid.removeRow && grid.rows > 1 && grid.emptyRow(row)) {
        handled()
        next.current = [row ? row - 1 : 0, 0]
        grid.removeRow(row)
      } else if (column > 0) { handled(); go(row, column - 1) }
    }
  }
  return { root, onKeyDown, go, /** Focus moves there once it exists. */ then: (row: number, column: number) => { next.current = [row, column] } }
}

/* ---- who else is here ---- */

export type Peer = { name: string; color: string }
export const awarenessOf = (editor: Editor): Awareness | undefined =>
  editor.extensionManager.extensions.find(extension => extension.name === 'collaborationCaret')?.options.provider?.awareness

/** Where the others are typing, by place. Says where this person is too. */
export function usePlaces(editor: Editor, block: string | undefined) {
  const { editing } = useContext(DocumentContext)
  const awareness = awarenessOf(editor)
  const [peers, show] = useState(new Map<string, Peer>())
  useEffect(() => {
    if (!awareness || !block) return
    const read = () => {
      const found = new Map<string, Peer>()
      for (const [id, state] of awareness.getStates()) {
        const { place, user } = state as { place?: string; user?: Peer }
        if (id !== awareness.clientID && user && place?.startsWith(block + '/')) found.set(place.slice(block.length + 1), user)
      }
      show(old => old.size === found.size && [...found].every(([key, peer]) => old.get(key)?.name === peer.name) ? old : found)
    }
    read()
    awareness.on('change', read)
    return () => awareness.off('change', read)
  }, [awareness, block])
  const say = (place: string | undefined) => {
    const next = place === undefined ? null : block + '/' + place
    if (editing && awareness && (awareness.getLocalState()?.place ?? null) !== next) awareness.setLocalStateField('place', next)
  }
  return {
    peers,
    /** Put on the element around the cells, each of which names itself with data-place. */
    onFocus: (event: { target: EventTarget }) => say((event.target as HTMLElement).closest<HTMLElement>('[data-place]')?.dataset.place),
    onBlur: (event: { currentTarget: HTMLElement; relatedTarget: EventTarget | null }) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) say(undefined) },
  }
}

export const peerProps = (peer: Peer | undefined) => peer ? { 'data-peer-name': peer.name, style: { '--peer': peer.color } as React.CSSProperties } : {}
