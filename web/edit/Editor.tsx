import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKey, type MouseEvent as ReactMouse, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Code2, Eye, Redo2, Undo2 } from 'lucide-react'
import { allowedStyle } from '../../src/edit'
import { rgba } from './color'
import type { PageLink } from './link'
import { nameOf } from './names'
import Panel, { type Styles } from './Panel'
import { readReport, type Box, type Detail, type Ref, type Report, type Tokens } from './reports'
import { changed, current, forPage, useTrials, type Item } from './trials'
import './edit.css'

type State = Extract<Report, { type: 'state' }>
type Answer = Extract<Report, { type: 'ref' }>
type Typing = { ref: Ref; index: number; start: string | null; base: string; draft: string }
const narrow = () => innerWidth < 600
// How long a second click of a double click can take.
const twice = 500

/** The same element a change already stands under, or a new record of it. */
function upsert(items: Item[], ref: Ref, detail: Detail, width: number, edit: (item: Item) => void) {
  const at = items.findIndex(item => item.selector === ref.selector)
  const item: Item = at >= 0 ? structuredClone(items[at]!)
    : { ...ref, name: nameOf(detail), words: detail.words, all: false, count: detail.alike, width, css: {}, runs: {} }
  const before = JSON.stringify(item)
  edit(item)
  if (JSON.stringify(item) === before) return items
  item.width = width
  return at >= 0 ? items.map((other, i) => i === at ? item : other) : [...items, item]
}

const place = ({ x, y, w, h }: Box): CSSProperties => ({ left: x, top: y, width: w, height: h })
const itemFor = (list: Item[], ref: Ref) => list.find(item => item.selector === ref.selector)

export default function Editor({ link, active, slot, done, source, count }: {
  link: PageLink
  active: boolean
  /** Where the buttons of this mode go, in the bar above the page. */
  slot: HTMLElement | null
  done: () => void
  source: () => void
  count: (changes: number) => void
}) {
  const trials = useTrials()
  const [picked, pick] = useState<Ref[]>([])
  const [hover, point] = useState<Ref | null>(null)
  const [typing, type] = useState<Typing | null>(null)
  const [state, show] = useState<State>()
  const [details, know] = useState(new Map<string, Detail>())
  const [tokens, learn] = useState<Tokens>()
  const [before, compare] = useState(false)
  const [page, reload] = useState(0)
  const [left, flip] = useState<number>()
  // While it lets clicks through, the second click of a double click reaches the page under a panel that has just come up.
  const [passing, pass] = useState(false)
  const [hidden, hide] = useState(false)
  const panel = useRef<HTMLElement>(null), later = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pressed = useRef<{ x: number; y: number }>(undefined)
  const root = useRef<HTMLDivElement>(null), canvas = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null)
  // Levels gone into, so Escape can step back out one at a time.
  const trail = useRef<Ref[][]>([])
  const turn = useRef(0), seq = useRef(0), asked = useRef(0), placed = useRef('')
  const watching = useRef<Ref[]>([])
  const waiting = useRef(new Map<number, (answer: Answer | null) => void>())

  useEffect(() => link.listen(data => {
    if ((data as { type?: unknown }).type === 'attached') return reload(n => n + 1)
    const report = readReport(data)
    if (report?.type === 'tokens') learn(report)
    else if (report?.type === 'ref') { waiting.current.get(report.id)?.(report); waiting.current.delete(report.id) }
    else if (report?.type === 'state' && report.seq === seq.current) {
      show(report)
      know(new Map(watching.current.flatMap((ref, i) => report.picked[i] ? [[ref.selector, report.picked[i]!] as const] : [])))
    }
  }), [link])

  function ask(message: object) {
    const id = ++asked.current
    link.send({ ...message, id })
    return new Promise<Answer | null>(resolve => {
      waiting.current.set(id, resolve)
      // A page that never answers must not leave the next press waiting.
      setTimeout(() => { if (waiting.current.delete(id)) resolve(null) }, 1000)
    })
  }

  useEffect(() => { link.send({ type: 'mode', on: active }) }, [active, page])
  useEffect(() => { link.send({ type: 'trial', items: forPage(trials.items), before }) }, [trials.items, before, page])
  useEffect(() => {
    watching.current = picked
    link.send({ type: 'watch', seq: ++seq.current, hover, picked, writing: typing && { ...typing.ref, index: typing.index } })
  }, [picked, hover, typing?.ref, typing?.index, page, active])

  const total = trials.items.filter(changed).length
  useEffect(() => { count(total) }, [total])

  const clear = () => { trail.current = []; turn.current++; pick([]); point(null); type(null); trials.settle() }
  useEffect(() => {
    if (active) { canvas.current?.focus({ preventScroll: true }); return }
    clear()
    compare(false)
    show(undefined)
  }, [active])

  function choose(next: Ref[]) {
    pick(next)
    type(null)
    point(null)
    trials.settle()
  }

  const chosen = picked.map(ref => details.get(ref.selector))
  const ready = picked.length > 0 && chosen.every(Boolean)
  const last = picked.length - 1
  // The panel reads the last one picked first.
  const order = picked.map((_, i) => last - i)
  const width = () => Math.round(link.frame?.clientWidth ?? innerWidth)

  // Which side the panel takes is settled once for each pick, so it never jumps while values change.
  // It stays off the spot just pressed where it can.
  useEffect(() => {
    const key = picked.map(ref => ref.selector).join()
    const box = chosen[last]?.box, area = root.current?.getBoundingClientRect()
    if (!key) { placed.current = ''; clearTimeout(later.current); pass(false) }
    if (!key || !box || !area || placed.current === key) return
    placed.current = key
    const point = pressed.current
    let covered = false, scroll = 0
    if (narrow()) {
      const room = area.height * 0.48
      covered = !!point && point.y > area.top + room
      if (box.y + Math.min(box.h, room / 2) > room || box.y < 0) scroll = box.y - room * 0.2
      flip(undefined)
    } else {
      // The panel stands at the right of the window, or else at the left of the page.
      const beside = area.right > innerWidth - 290
      const onRight = !!point && beside && point.x > innerWidth - 290, onLeft = !!point && point.x < area.left + 290
      const taken = beside && box.x + box.w > area.width - 280 && box.x > 280
      const other = onRight ? !onLeft : !onLeft && taken
      flip(other ? area.left + 10 : undefined)
      covered = other ? onLeft : onRight
    }
    pass(covered)
    clearTimeout(later.current)
    // The words must not move from under the pointer before the second click either.
    later.current = setTimeout(() => { pass(false); if (scroll) link.send({ type: 'scroll', x: 1, y: 1, dx: 0, dy: scroll }) }, covered ? twice : 0)
  }, [picked, details.has(picked[last]?.selector ?? '')])
  useEffect(() => () => clearTimeout(later.current), [])

  // The panel makes way for the typing box when the two would meet.
  const written = typing && typing.start !== null && !before ? state?.writing : undefined
  useLayoutEffect(() => {
    const at = panel.current?.getBoundingClientRect(), area = root.current?.getBoundingClientRect()
    hide(!!written && !!at && !!area && area.left + written.x < at.right && area.left + written.x + written.w > at.left
      && area.top + written.y < at.bottom && area.top + written.y + written.h > at.top)
  }, [written?.x, written?.y, written?.w, written?.h, left])

  function set(tag: string, styles: Styles) {
    trials.change(tag + picked.map(ref => ref.selector).join(), items => picked.reduce((list, ref) => {
      const detail = details.get(ref.selector)
      return detail ? upsert(list, ref, detail, width(), item => {
        for (const [property, value] of Object.entries(styles(detail, item))) {
          if (!allowedStyle(property, value)) continue
          const before = item.css[property]?.before ?? current(property, detail)
          if (value === before) delete item.css[property]
          else item.css[property] = { before, after: value }
        }
      }) : list
    }, items))
  }
  function reset(properties: string[]) {
    trials.change('reset', items => items.map(item => picked.some(ref => ref.selector === item.selector)
      ? { ...item, css: Object.fromEntries(Object.entries(item.css).filter(([name]) => !properties.includes(name))) } : item))
  }
  function all(value: boolean) {
    const ref = picked[last]!, detail = details.get(ref.selector)
    if (detail) trials.change('all', items => upsert(items, ref, detail, width(), item => { item.all = value }))
  }

  async function walk(to: 'parent' | 'child' | 'next' | 'prev' | 'text') {
    pressed.current = undefined
    const mine = ++turn.current, from = picked[last] ?? null
    const answer = await ask({ type: 'walk', from, to })
    if (mine !== turn.current || !answer?.ref) return
    if (to === 'child') trail.current.push(picked)
    else if (to === 'parent') trail.current = []
    if (to === 'text' && answer.index !== undefined) return write(answer.ref, answer.index)
    choose([answer.ref])
  }
  function write(ref: Ref, index: number) {
    choose([ref])
    type({ ref, index, start: null, base: '', draft: '' })
  }
  async function press(x: number, y: number, more: boolean) {
    const mine = ++turn.current
    type(null)
    const answer = await ask({ type: 'point', x, y, want: 'press', from: !more && picked.length === 1 ? picked[0] : null })
    if (mine !== turn.current) return
    const ref = answer?.ref
    if (more) {
      if (ref) choose(picked.some(item => item.selector === ref.selector) ? picked.filter(item => item.selector !== ref.selector) : [...picked, ref].slice(-20))
      return
    }
    if (!ref) return clear()
    if (answer.deeper) trail.current.push(picked)
    else if (ref.selector !== picked[0]?.selector) trail.current = []
    choose([ref])
  }
  async function retype(x: number, y: number) {
    const mine = ++turn.current
    const answer = await ask({ type: 'point', x, y, want: 'text' })
    if (mine !== turn.current || !answer?.ref) return
    if (answer.index === undefined) return choose([answer.ref])
    trail.current = []
    write(answer.ref, answer.index)
  }

  // The words to type over arrive with the first report about them.
  useEffect(() => {
    const written = state?.writing
    if (!typing || typing.start !== null || !written || !details.has(typing.ref.selector)) return
    const run = trials.items.find(item => item.selector === typing.ref.selector)?.runs[typing.index]
    type({ ...typing, start: written.value, base: run?.before ?? written.value, draft: written.value })
  }, [state, details, typing])
  const open = !!typing && typing.start !== null
  useEffect(() => { if (open) { field.current?.focus({ preventScroll: true }); field.current?.select() } }, [open])

  function words(typed: Typing, draft: string) {
    const detail = details.get(typed.ref.selector)
    type({ ...typed, draft })
    if (detail) trials.change('words' + typed.ref.selector + typed.index, items => upsert(items, typed.ref, detail, width(), item => {
      if (draft === typed.base) delete item.runs[typed.index]
      else item.runs[typed.index] = { before: typed.base, after: draft }
    }))
  }
  function finish() {
    type(null)
    trials.settle()
    canvas.current?.focus({ preventScroll: true })
  }
  function typingKey(event: ReactKey) {
    // Enter and Escape belong to the input method while it is composing.
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Enter') { event.preventDefault(); finish() }
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (typing && typing.start !== null && typing.draft !== typing.start) words(typing, typing.start)
      finish()
    }
  }

  const keys = useRef<(event: KeyboardEvent) => void>(() => {})
  keys.current = event => {
    const target = event.target as HTMLElement
    if (event.defaultPrevented || event.isComposing || target.closest?.('input, textarea, dialog, [contenteditable="true"]')) return
    const took = () => { event.preventDefault(); event.stopPropagation() }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { took(); return event.shiftKey ? trials.redo() : trials.undo() }
    if (event.metaKey || event.ctrlKey || document.querySelector('.if-edit-float')) return
    if (event.key === 'Escape') {
      took()
      const back = trail.current.pop()
      if (back) return choose(back)
      if (picked.length) return clear()
      return done()
    }
    // Arrows and Enter act on the selection only while the keyboard is on the page or the panel, not on the lists beside them.
    const here = target === document.body || target === canvas.current
    if (!here) return
    if (event.key === 'Enter') {
      took()
      if (!picked.length) return void walk('child')
      if (event.shiftKey) return void walk('parent')
      return void walk(details.get(picked[last]!.selector)?.plain ? 'text' : 'child')
    }
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!arrow || !picked.length) return
    took()
    if (event.altKey) return void walk(event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? 'prev' : 'next')
    const by = event.shiftKey ? 10 : 1
    set('nudge', (detail, item) => {
      const now = item.css.translate?.after ?? current('translate', detail), [x = 0, y = 0] = now === 'none' ? [] : now.split(' ').map(parseFloat)
      const nx = x + arrow[0]! * by, ny = y + arrow[1]! * by
      return { translate: nx || ny ? nx + 'px ' + ny + 'px' : 'none', ...detail.style.display === 'inline' && { display: 'inline-block' } }
    })
  }
  useEffect(() => {
    if (!active) return
    const key = (event: KeyboardEvent) => keys.current(event)
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [active])

  const at = (event: { clientX: number; clientY: number }) => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  // The page never gets the pointer in this mode, so its own buttons rest and scrolling is passed on by hand.
  useEffect(() => {
    const node = canvas.current
    if (!active || !node) return
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1
      link.send({ type: 'scroll', ...at(event), dx: event.deltaX * unit, dy: event.deltaY * unit })
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [active])

  const down = useRef<{ x: number; y: number; lastX: number; lastY: number; moved: boolean }>(null)
  const tapped = useRef({ x: 0, y: 0, at: 0, finger: false })
  const dragged = useRef(false), hovering = useRef(false)
  function pointerDown(event: PointerEvent) {
    if (event.button) return
    event.currentTarget.setPointerCapture(event.pointerId)
    down.current = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false }
    dragged.current = false
    tapped.current.finger = event.pointerType === 'touch'
  }
  async function pointerMove(event: PointerEvent) {
    const press = down.current
    if (press) {
      if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 8) return
      press.moved = dragged.current = true
      if (event.pointerType === 'touch') link.send({ type: 'scroll', ...at(event), dx: press.lastX - event.clientX, dy: press.lastY - event.clientY })
      press.lastX = event.clientX
      press.lastY = event.clientY
      return
    }
    // One question at a time. A fast pointer only needs the latest answer.
    if (event.pointerType === 'touch' || hovering.current || typing) return
    hovering.current = true
    const mine = turn.current
    const answer = await ask({ type: 'point', ...at(event), want: 'press', from: picked.length === 1 ? picked[0] : null })
    hovering.current = false
    if (mine === turn.current) point(old => old?.selector === answer?.ref?.selector ? old : answer?.ref ?? null)
  }
  function click(event: ReactMouse) {
    if (dragged.current) return
    const { x, y } = at(event)
    pressed.current = { x: event.clientX, y: event.clientY }
    // Phones count every tap as a first one, so two quick taps in one place are told apart here.
    const last = tapped.current, again = last.finger && event.timeStamp - last.at < twice && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 24
    tapped.current = { x: event.clientX, y: event.clientY, at: event.timeStamp, finger: last.finger }
    if ((event.detail > 1 || again) && !event.shiftKey) void retype(x, y)
    else void press(x, y, event.shiftKey)
  }

  const holding = {
    onPointerDown: (event: PointerEvent) => { event.currentTarget.setPointerCapture(event.pointerId); compare(true) },
    onPointerUp: () => compare(false), onPointerCancel: () => compare(false), onBlur: () => compare(false),
    onKeyDown: (event: ReactKey) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); compare(true) } },
    onKeyUp: () => compare(false),
  }

  if (!active) return null
  return <div className="if-ui if-edit" ref={root}>
    <div ref={canvas} className="if-edit-canvas" role="application" tabIndex={0} aria-label="编辑页面。回车选中第一块，再按回车进入里面，方向键挪动，Esc 退出"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={() => { down.current = null }} onPointerCancel={() => { down.current = null }}
      onPointerLeave={() => point(null)} onClick={click} />
    <div className="if-edit-marks" aria-hidden="true">
      {state?.hover && hover && !picked.some(ref => ref.selector === hover.selector) && <i className="is-hover" style={place(state.hover)} />}
      {picked.length === 1 && itemFor(trials.items, picked[0]!)?.all && state?.group.map((box, i) => <i key={i} className="is-same" style={place(box)} />)}
      {chosen.map((detail, i) => detail && <i key={picked[i]!.selector} className="is-picked" style={place(detail.box)} />)}
    </div>
    {typing && written && <textarea ref={field} className="if-edit-text" aria-label="改这段文字" rows={1} value={typing.draft} spellCheck={false}
      onChange={event => words(typing, event.target.value.replace(/\n/g, ' '))} onKeyDown={typingKey} onBlur={() => { type(null); trials.settle() }}
      style={{
        left: written.x, top: written.y, width: Math.max(written.w + 2, 40), height: Math.max(written.h, 18),
        fontFamily: written.family, fontSize: written.size, fontWeight: written.weight, fontStyle: written.slant, lineHeight: written.line,
        letterSpacing: written.spacing, textAlign: written.align as CSSProperties['textAlign'], textTransform: written.transform as CSSProperties['textTransform'],
        color: written.color, background: rgba(written.back).a < 1 ? 'white' : written.back,
      }} />}
    {ready && <aside ref={panel} className={'if-edit-panel' + (left !== undefined ? ' is-left' : '') + (before ? ' is-before' : '')} aria-label="元素样式"
      style={{ left, visibility: hidden ? 'hidden' : undefined, pointerEvents: passing ? 'none' : undefined }} inert={before}>
      <Panel details={order.map(i => chosen[i]!)} items={order.map(i => itemFor(trials.items, picked[i]!))} tokens={tokens} set={set} reset={reset}
        settle={trials.settle} all={all} parent={() => void walk('parent')} close={() => { clear(); canvas.current?.focus() }} />
    </aside>}
    {slot && createPortal(<>
      <button type="button" className="is-talk" aria-label="撤销" title="撤销 ⌘Z" disabled={!trials.canUndo} onClick={trials.undo}><Undo2 size={16} /></button>
      <button type="button" className="is-talk" aria-label="重做" title="重做 ⇧⌘Z" disabled={!trials.canRedo} onClick={trials.redo}><Redo2 size={16} /></button>
      <button type="button" className="is-talk" aria-label="按住看修改前" title="按住看修改前" aria-pressed={before} disabled={!total} {...holding}><Eye size={17} /></button>
      <button type="button" className="is-talk" aria-label="源码" title="源码" onClick={source}><Code2 size={17} /></button>
      <button type="button" className="is-share is-solid" onClick={done}>完成</button>
    </>, slot)}
  </div>
}

