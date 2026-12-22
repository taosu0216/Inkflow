import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKey, type MouseEvent as ReactMouse, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, Eye, Redo2, Undo2, X } from 'lucide-react'
import type { Project, Room } from '../../src/domain'
import { Popover } from '../shell/Popover'
import { allowedStyle, shadows } from '../../src/edit'
import { fetchPicture, keepPicture, pictureOf } from '../preview/pictures'
import { client, messageFor } from '../session'
import { rgba } from './color'
import { drop, Handles, movable, moved } from './drag'
import { hash } from './hash'
import type { PageLink } from './link'
import { nameOf } from './names'
import Panel, { type Styles } from './Panel'
import { readReport, type Box, type Detail, type Ref, type Report, type Seat, type Step, type Tokens } from './reports'
import type { SharedEdits } from './shared'
import { changed, changes, current, forPage, keyFor, narrowed, onPage, targets, useTrials, type Change, type Item } from './trials'
import './edit.css'

type State = Extract<Report, { type: 'state' }>
type Answer = Extract<Report, { type: 'ref' }>
type Reply = Extract<Report, { type: 'ref' | 'where' }>
type Typing = { ref: Ref; index: number; start: string | null; base: string; draft: string }
const narrow = () => innerWidth < 600
// How long a second click of a double click can take.
const twice = 500

/** What a record needs to know about its element. */
type About = Pick<Item, 'name' | 'tag' | 'classes' | 'trail' | 'link' | 'component' | 'count'>
const hashed = (trail: Step[]) => trail.map(([tag, index, count, id, classes]): Step => [tag, index, count, hash(id), hash(classes)])
const about = (detail: Detail): About => ({ name: nameOf(detail), tag: detail.tag, classes: (detail.trail.at(-1)?.[4] ?? '').slice(0, 160),
  trail: hashed(detail.trail), link: hash(detail.link), component: detail.component || undefined, count: detail.alike })
const around = (seat: Seat): About => ({
  name: nameOf({ tag: seat.tag, kids: seat.kids.length, plain: false, style: { display: seat.display, 'flex-direction': seat.direction } } as unknown as Detail),
  tag: seat.tag, classes: seat.classes.slice(0, 160), trail: hashed(seat.trail), link: '', component: seat.component || undefined, count: 1 })

/** The same element a change already stands under, or a new record of it. */
function upsert(items: Item[], ref: Ref, known: About, width: number, page: string, edit: (item: Item) => void) {
  const at = items.findIndex(item => item.selector === ref.selector && onPage(item, page))
  const item: Item = at >= 0 ? structuredClone(items[at]!)
    : { ...ref, ...known, key: keyFor(ref.selector, page), ...page && { page }, all: false, width, css: {}, runs: {} }
  const before = JSON.stringify(item)
  edit(item)
  if (JSON.stringify(item) === before) return items
  item.width = width
  return at >= 0 ? items.map((other, i) => i === at ? item : other) : [...items, item]
}

const labels: Record<string, string> = {
  'font-size': '字号', 'font-weight': '粗细', 'line-height': '行距', 'letter-spacing': '字距', 'text-align': '对齐', color: '颜色',
  width: '宽', height: '高', translate: '位置', 'padding-top': '内边距上', 'padding-right': '内边距右', 'padding-bottom': '内边距下', 'padding-left': '内边距左',
  'margin-top': '外边距上', 'margin-right': '外边距右', 'margin-bottom': '外边距下', 'margin-left': '外边距左',
  'row-gap': '上下间隔', 'column-gap': '左右间隔', 'flex-direction': '方向', 'justify-content': '横向靠齐', 'justify-items': '横向靠齐', 'align-items': '纵向靠齐',
  'border-radius': '圆角', 'background-color': '背景', 'border-width': '边框粗细', 'border-color': '边框颜色', 'box-shadow': '阴影', opacity: '不透明度',
}
const strengths: Record<string, string> = { [shadows.small]: '小', [shadows.medium]: '中', [shadows.large]: '大', custom: '原有' }
const words: Record<string, string> = {
  left: '左', center: '中', right: '右', row: '横排', column: '竖排', 'flex-start': '靠前', start: '靠前', 'flex-end': '靠后', end: '靠后', transparent: '无', normal: '自动', auto: '自动', none: '无',
}
const plain = (value: string) => strengths[value] ?? words[value] ?? value.replace(/px/g, '')
const boxed = ({ x, y, w, h }: Box): CSSProperties => ({ left: x, top: y, width: w, height: h })
const itemFor = (list: Item[], ref: Ref) => list.find(item => item.selector === ref.selector)
const pageName = (item: Item) => item.page?.split('/').at(-1)?.replace(/\.html$/, '')

export default function Editor({ link, kind, room, shared, active, presenting, slot, done, closable, count, text, rewrite, hand }: {
  link: PageLink
  kind: 'html' | 'react' | 'bundle'
  /** Where pictures are uploaded to. */
  room?: Room
  /** What everyone is trying on the work. */
  shared: SharedEdits
  active: boolean
  presenting: boolean
  /** Where the buttons of this mode go, in the bar above the page. */
  slot: HTMLElement | null
  done: () => void
  /** Whether the list beside the work is out of sight, so the bar needs its own way out. */
  closable: boolean
  count: (changes: number) => void
  /** The page's source, to tell beforehand what cannot be written into it. */
  text: string
  rewrite: (make: (project: Project) => Project | undefined) => Promise<boolean>
  /** Gives the named trials to the assistant as one round of review. */
  hand?: (targets: string[], all: boolean) => Promise<boolean>
}) {
  const trials = useTrials(shared, link.page)
  const [picked, pick] = useState<Ref[]>([])
  const [hover, point] = useState<Ref | null>(null)
  const [typing, type] = useState<Typing | null>(null)
  const [state, show] = useState<State>()
  const [details, know] = useState(new Map<string, Detail>())
  const [tokens, learn] = useState<Tokens>()
  const [before, compare] = useState(false)
  const [loads, reload] = useState(0)
  // Selectors of trials whose element the page no longer has.
  const [gone, lose] = useState<string[]>([])
  const [mineOnly, keepToMine] = useState(false)
  // What a drag would do, shown on the page before the pointer lets go.
  const [sketch, draw] = useState<Item[] | null>(null)
  const [gap, mark] = useState<Box>()
  // The panel steps out of the way while an element is carried, since it may belong where the panel is.
  const [carrying, carry] = useState(false)
  const [near, approach] = useState(false)
  const [swapping, upload] = useState(false)
  const [fault, fail] = useState('')
  const [pictures, arrived] = useState(0)
  // Fingers scroll, so nothing is dragged with them or on a phone.
  const [fine] = useState(() => !matchMedia('(pointer: coarse)').matches)
  const [left, flip] = useState<number>()
  // While it lets clicks through, the second click of a double click reaches the page under a panel that has just come up.
  const [passing, pass] = useState(false)
  const [hidden, hide] = useState(false)
  const panel = useRef<HTMLElement>(null), later = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pressed = useRef<{ x: number; y: number }>(undefined)
  const [refused, refuse] = useState<Record<string, string>>({})
  const [saving, hold] = useState(false)
  const [listing, list] = useState(false)
  const counter = useRef<HTMLButtonElement>(null)
  // While the saved page is on its way, the old one keeps what it shows. `back` is where its reader was.
  const leaving = useRef<{ back?: { x: number; y: number } }>(null)
  const root = useRef<HTMLDivElement>(null), canvas = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null)
  // Levels gone into, so Escape can step back out one at a time.
  const trail = useRef<Ref[][]>([])
  const turn = useRef(0), seq = useRef(0), asked = useRef(0), placed = useRef('')
  const watching = useRef<Ref[]>([])
  const waiting = useRef(new Map<number, (reply: Reply | null) => void>())

  useEffect(() => link.listen(data => {
    if ((data as { type?: unknown }).type === 'attached') {
      const back = leaving.current?.back
      leaving.current = null
      if (back) link.send({ type: 'return', x: back.x, y: back.y })
      lose([])
      return reload(n => n + 1)
    }
    const report = readReport(data)
    if (report?.type === 'tokens') learn(report)
    else if (report?.type === 'missing') lose(report.selectors)
    else if (report?.type === 'ref' || report?.type === 'where') { waiting.current.get(report.id)?.(report); waiting.current.delete(report.id) }
    else if (report?.type === 'state' && report.seq === seq.current) {
      show(report)
      know(new Map(watching.current.flatMap((ref, i) => report.picked[i] ? [[ref.selector, report.picked[i]!] as const] : [])))
    }
  }), [link])

  function ask<T extends Reply = Answer>(message: object) {
    const id = ++asked.current
    link.send({ ...message, id })
    return new Promise<T | null>(resolve => {
      waiting.current.set(id, resolve as (reply: Reply | null) => void)
      // A page that never answers must not leave the next press waiting.
      setTimeout(() => { if (waiting.current.delete(id)) resolve(null) }, 1000)
    })
  }

  useEffect(() => { link.send({ type: 'mode', on: active }) }, [active, loads])
  // An audience sees the page as it is, not what is being tried on it.
  const shown = sketch?.filter(item => onPage(item, link.page)) ?? trials.here
  const stored = [...new Set(shown.flatMap(item => item.css.src?.after ?? []))]
  useEffect(() => {
    if (room && stored.length) void Promise.all(stored.map(src => fetchPicture(room, false, src))).then(() => arrived(n => n + 1))
  }, [room, stored.join()])
  const applied = useMemo(() => JSON.stringify(forPage(shown, src => room && pictureOf(room, false, src))), [sketch, trials.here, room, pictures])
  useEffect(() => { if (!leaving.current) link.send({ type: 'trial', items: JSON.parse(applied), before: before || presenting }) }, [applied, before, presenting, loads])
  useEffect(() => {
    watching.current = picked
    link.send({ type: 'watch', seq: ++seq.current, hover, picked, writing: typing && { ...typing.ref, index: typing.index } })
  }, [picked, hover, typing?.ref, typing?.index, loads, active])

  const tried = trials.items.filter(changed), total = tried.length
  useEffect(() => { count(total) }, [total])
  // What still waits to be written or handed over: not yet with the assistant, and someone else's only if wanted.
  const waits = (change: Change) => !change.sent && (!mineOnly || !!change.mine)
  const pending = tried.map(item => narrowed(item, waits)).filter(changed)
  const others = tried.flatMap(item => changes(item).filter(([, change]) => !change.mine && !change.sent).map(([, change]) => change.by!))
  // Say what cannot be written before anyone presses save. The code for it is fetched when there is something to write.
  const stamp = JSON.stringify(pending.map(item => [item.selector, item.css, item.runs, item.all]))
  useEffect(() => {
    if (kind !== 'html' || !pending.length) return refuse({})
    let late = false
    const wait = setTimeout(() => void import('./write').then(({ writeInto }) => { if (!late) refuse(writeInto(text, pending).refused) }), 200)
    return () => { late = true; clearTimeout(wait) }
  }, [stamp, text])
  const savable = kind === 'html' ? pending.filter(item => !refused[item.selector]) : []
  // An assistant reads the room, so what the room does not hold cannot be handed over.
  const handable = hand ? pending.map(item => narrowed(item, change => !change.local)).filter(item => changed(item) && (kind !== 'html' || refused[item.selector])) : []

  async function save() {
    if (saving || !savable.length) return
    hold(true)
    try {
      const { writeInto } = await import('./write')
      const where = await ask<Extract<Reply, { type: 'where' }>>({ type: 'where' })
      let written: ReturnType<typeof writeInto> | undefined
      const done = await rewrite(project => {
        written = writeInto(project.files['index.html']!, pending)
        if (!written.saved.length) return
        leaving.current = { back: where ?? undefined }
        return { ...project, files: { ...project.files, 'index.html': written.html } }
      })
      if (written) refuse(written.refused)
      if (done && written) {
        clear()
        show(undefined)
        const saved = written.saved
        trials.drop(pending.filter(item => saved.includes(item.selector)).flatMap(item => targets(item)), true)
        if (Object.keys(written.refused).length) list(true)
      } else leaving.current = null
      // Should the new page never arrive, the old one goes on taking changes.
      setTimeout(() => { if (leaving.current) { leaving.current = null; reload(n => n + 1) } }, 5000)
    } finally {
      hold(false)
    }
  }
  async function give() {
    if (saving || !hand || !handable.length) return
    hold(true)
    try {
      // The assistant reads what the room holds, so what is on its way goes first.
      await shared.flush()
      if (await hand(handable.flatMap(item => targets(item)), !mineOnly && others.length > 0)) await shared.read()
    } finally {
      hold(false)
    }
  }

  const clear = () => { trail.current = []; turn.current++; pick([]); point(null); type(null); draw(null); mark(undefined); fail(''); trials.settle() }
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
    draw(null)
    mark(undefined)
    fail('')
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

  /** The list with these values set on everything picked, measured from what the elements were. */
  const styled = (list: Item[], styles: Styles, from: Map<string, Detail>) => picked.reduce((list, ref) => {
    const detail = from.get(ref.selector)
    return detail ? upsert(list, ref, about(detail), width(), link.page, item => {
      for (const [property, value] of Object.entries(styles(detail, item))) {
        if (!allowedStyle(property, value)) continue
        const old = item.css[property], before = old?.before ?? current(property, detail)
        if (value === before) delete item.css[property]
        // The same value again stays as it was, and whose it was.
        else if (value !== old?.after) item.css[property] = { before, after: value }
      }
    }) : list
  }, list)
  function set(tag: string, styles: Styles) {
    trials.change(tag + picked.map(ref => ref.selector).join(), items => styled(items, styles, details))
  }

  // A drag on a handle. What the element was is kept from the first move, since the page reports the drawn values.
  const drawn = useRef<{ styles: Styles; from: Map<string, Detail> }>(null)
  function pull(styles: Styles, detail: Detail) {
    drawn.current = { styles, from: new Map([[picked[last]!.selector, detail]]) }
    draw(styled(trials.items, styles, drawn.current.from))
  }
  function release() {
    const done = drawn.current
    drawn.current = null
    draw(null)
    if (!done) return
    trials.settle()
    trials.change('drag', items => styled(items, done.styles, done.from))
    trials.settle()
  }

  /** Puts the picked element at another place among its siblings. The change belongs to what holds them. */
  function place(detail: Detail, to: number) {
    const seat = detail.seat, order = seat && moved(seat, to)
    if (!seat || !order) return
    const here = picked[last]!
    trials.settle()
    trials.change('place', items => upsert(items, seat.parent, around(seat), width(), link.page, item => {
      const before = item.css.sequence?.before ?? seat.kids.map(hash).join(',')
      if (order.every((old, i) => old === i)) delete item.css.sequence
      else item.css.sequence = { before, after: order.join(), shown: here.said.slice(0, 100) }
    }))
    trials.settle()
  }

  async function swap(file: File) {
    const ref = picked[last]!, detail = details.get(ref.selector)
    if (!room || !detail) return
    upload(true)
    fail('')
    try {
      const { src } = await client.uploadImage(room, new Uint8Array(await file.arrayBuffer()))
      await keepPicture(room, src, file)
      trials.settle()
      trials.change('src' + ref.selector, items => upsert(items, ref, about(detail), width(), link.page, item => {
        const old = item.css.src
        if (src === detail.link && !old) return
        item.css.src = { before: old?.before ?? hash(detail.link), after: src,
          shown: old?.shown ?? (detail.link.startsWith('data:') ? '内嵌图片' : detail.link.slice(0, 100)) }
      }))
      trials.settle()
    } catch (error) {
      fail(messageFor(error))
    } finally {
      upload(false)
    }
  }
  function reset(properties: string[]) {
    trials.change('reset', items => items.map(item => onPage(item, link.page) && picked.some(ref => ref.selector === item.selector)
      ? { ...item, css: Object.fromEntries(Object.entries(item.css).filter(([name]) => !properties.includes(name))) } : item))
  }
  function all(value: boolean) {
    const ref = picked[last]!, detail = details.get(ref.selector)
    if (detail) trials.change('all', items => upsert(items, ref, about(detail), width(), link.page, item => { item.all = value }))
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
    const run = itemFor(trials.here, typing.ref)?.runs[typing.index]
    type({ ...typing, start: written.value, base: run?.before ?? hash(written.value), draft: written.value })
  }, [state, details, typing])
  const open = !!typing && typing.start !== null
  useEffect(() => { if (open) { field.current?.focus({ preventScroll: true }); field.current?.select() } }, [open])

  function words(typed: Typing, draft: string) {
    const detail = details.get(typed.ref.selector)
    type({ ...typed, draft })
    if (detail) trials.change('words' + typed.ref.selector + typed.index, items => upsert(items, typed.ref, about(detail), width(), link.page, item => {
      const shown = item.runs[typed.index]?.shown ?? typed.start!.slice(0, 100)
      if (hash(draft) === typed.base) delete item.runs[typed.index]
      else item.runs[typed.index] = { before: typed.base, shown, after: draft }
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
  const saveNow = useRef(async () => {})
  saveNow.current = save
  keys.current = event => {
    const target = event.target as HTMLElement
    if (event.defaultPrevented || event.isComposing) return
    const took = () => { event.preventDefault(); event.stopPropagation() }
    // ⌘S saves what is on trial, from a field too: leaving the field first hands over what is in it.
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && total && !target.closest?.('dialog')) {
      took()
      ;(document.activeElement as HTMLElement | null)?.blur()
      return void setTimeout(() => void saveNow.current())
    }
    // A field, a dialog or an open list takes its own keys.
    if (!active || target.closest?.('input, textarea, dialog, [contenteditable="true"], .is-menu')) return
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
    const earlier = event.key === 'ArrowUp' || event.key === 'ArrowLeft'
    // With Shift too, the element itself changes places.
    if (event.altKey && event.shiftKey) {
      const detail = details.get(picked[last]!.selector), seat = detail?.seat
      return void (detail && seat && place(detail, seat.visible.indexOf(seat.at) + (earlier ? -1 : 2)))
    }
    if (event.altKey) return void walk(earlier ? 'prev' : 'next')
    const by = event.shiftKey ? 10 : 1
    set('nudge', (detail, item) => {
      const now = item.css.translate?.after ?? current('translate', detail), [x = 0, y = 0] = now === 'none' ? [] : now.split(' ').map(parseFloat)
      const nx = x + arrow[0]! * by, ny = y + arrow[1]! * by
      return { translate: nx || ny ? nx + 'px ' + ny + 'px' : 'none', ...detail.style.display === 'inline' && { display: 'inline-block' } }
    })
  }
  useEffect(() => {
    if (!active && !total) return
    const key = (event: KeyboardEvent) => keys.current(event)
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [active, total > 0])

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

  const down = useRef<{ x: number; y: number; lastX: number; lastY: number; moved: boolean; carry?: Detail; to?: number }>(null)
  const tapped = useRef({ x: 0, y: 0, at: 0, finger: false })
  const dragged = useRef(false), hovering = useRef(false)
  const inside = (box: Box, { x, y }: { x: number; y: number }) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h
  function pointerDown(event: PointerEvent) {
    if (event.button) return
    event.currentTarget.setPointerCapture(event.pointerId)
    // Dragging what is already picked moves it among its siblings.
    const detail = picked.length === 1 ? details.get(picked[0]!.selector) : undefined
    const carry = fine && !narrow() && event.pointerType !== 'touch' && !event.shiftKey && movable(detail) && inside(detail!.box, at(event)) ? detail : undefined
    down.current = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false, carry }
    dragged.current = false
    tapped.current.finger = event.pointerType === 'touch'
  }
  async function pointerMove(event: PointerEvent) {
    const press = down.current
    if (press) {
      if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 8) return
      press.moved = dragged.current = true
      if (event.pointerType === 'touch') link.send({ type: 'scroll', ...at(event), dx: press.lastX - event.clientX, dy: press.lastY - event.clientY })
      else if (press.carry) {
        carry(true)
        const seat = press.carry.seat!, next = drop(seat, at(event))
        press.to = next.to
        mark(moved(seat, next.to) ? next.line : undefined)
      }
      press.lastX = event.clientX
      press.lastY = event.clientY
      return
    }
    const detail = picked.length === 1 ? details.get(picked[0]!.selector) : undefined
    approach(!!detail && inside(detail.box, at(event)))
    // One question at a time. A fast pointer only needs the latest answer.
    if (event.pointerType === 'touch' || hovering.current || typing) return
    hovering.current = true
    const mine = turn.current
    const answer = await ask({ type: 'point', ...at(event), want: 'press', from: picked.length === 1 ? picked[0] : null })
    hovering.current = false
    if (mine === turn.current) point(old => old?.selector === answer?.ref?.selector ? old : answer?.ref ?? null)
  }
  function pointerUp() {
    const press = down.current
    down.current = null
    mark(undefined)
    carry(false)
    if (press?.moved && press.carry && press.to !== undefined) place(press.carry, press.to)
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

  const peek = {
    onPointerDown: (event: PointerEvent) => { event.currentTarget.setPointerCapture(event.pointerId); compare(true) },
    onPointerUp: () => compare(false), onPointerCancel: () => compare(false), onBlur: () => compare(false),
    onKeyDown: (event: ReactKey) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); compare(true) } },
    onKeyUp: () => compare(false),
  }

  // What one change says in the list, and whose it is when it is someone else's.
  const lines = (item: Item) => [
    ...Object.entries(item.css).filter(([name]) => labels[name]).map(([name, { before, after, by, mine }]) => [labels[name] + ' ' + plain(before) + ' → ' + plain(after), mine ? '' : by]),
    ...Object.values(item.runs).map(({ after, by, mine }) => ['文字改为「' + after + '」', mine ? '' : by]),
    ...[item.css.sequence].flatMap(change => change ? [['顺序：挪了' + (change.shown ? '「' + change.shown.slice(0, 20) + '」' : '里面的一项'), change.mine ? '' : change.by]] : []),
    ...[item.css.src].flatMap(change => change ? [['换了图片', change.mine ? '' : change.by]] : []),
  ] as [string, string | undefined][]
  async function visit(item: Item) {
    if (!onPage(item, link.page)) return
    list(false)
    if (!active) return
    const ref = { selector: item.selector, said: item.said }
    link.send({ type: 'reveal', ref, block: 'center' })
    pressed.current = undefined
    choose([ref])
  }
  // One row, in this order whether or not the mode is on.
  const bar = slot && createPortal(<>
    {active && <>
      <button type="button" className="is-talk" aria-label="撤销" title="撤销 ⌘Z" disabled={!trials.canUndo} onClick={trials.undo}><Undo2 size={16} /></button>
      <button type="button" className="is-talk" aria-label="重做" title="重做 ⇧⌘Z" disabled={!trials.canRedo} onClick={trials.redo}><Redo2 size={16} /></button>
      <button type="button" className="is-talk" aria-label="按住看修改前" title="按住看修改前" aria-pressed={before} disabled={!total} {...peek}><Eye size={17} /></button>
    </>}
    {total > 0 && <>
      <button type="button" ref={counter} className="is-share is-line" aria-haspopup="dialog" aria-expanded={listing} title="看改了什么" onClick={() => list(!listing)}>{total} 处试改</button>
      {/* One thing to do next: write what can be written, then hand over the rest. */}
      {savable.length > 0 ? <button type="button" className="is-share is-solid" disabled={saving} title="写进源码 ⌘S" onClick={() => void save()}>保存</button>
        : handable.length > 0 && <button type="button" className="is-share is-solid" disabled={saving} title={kind === 'html' ? '这些写不进源码，让 AI 助手改' : '让 AI 助手写进代码'} onClick={() => void give()}>交给 AI 助手</button>}
    </>}
    {active && closable && <button type="button" className="is-share is-line" onClick={done}>完成</button>}
    {listing && total > 0 && <Popover anchor={counter} close={() => list(false)} label="试改的地方" role="group">
      <div className="if-edit-changes">{shared.problem && <p role="alert">{shared.problem}</p>}
        {tried.map(item => {
          const handed = changes(item).every(([, change]) => change.sent), name = item.name + item.said
          return <div key={item.key}>
            <button type="button" className="if-edit-what" onClick={() => void visit(item)}>
              <strong>{item.name}{item.all && ' · ' + item.count + ' 个一起'}</strong><span>{item.said}</span>
              {item.page && <small>在 {pageName(item)} 页</small>}
              {lines(item).map(([line, by]) => <small key={line}>{line}{by && <b>{by}</b>}</small>)}
              {onPage(item, link.page) && gone.includes(item.selector) ? <em>页面里找不到了</em>
                : handed ? <small>{changes(item).some(([, change]) => shared.handed.unread.has(change.round!)) ? '已交给 AI 助手' : '助手已收到'}</small>
                  : refused[item.selector] && <em>写不进源码：{refused[item.selector]}</em>}
              {changes(item).some(([, change]) => change.local) && <em>太长或没传上去：别人看不到，也交不了给助手</em>}
            </button>
            <button type="button" className="if-edit-drop" aria-label={'撤掉' + name} title="撤掉这一处"
              onClick={() => trials.change('drop', items => items.filter(other => other.key !== item.key))}><X size={14} /></button>
          </div>
        })}
        {others.length > 0 && <button type="button" className="if-edit-all is-check" aria-pressed={!mineOnly} onClick={() => keepToMine(!mineOnly)}>
          <i aria-hidden="true">{!mineOnly && <Check size={12} />}</i>包括 {[...new Set(others)].join('、')} 改的 {others.length} 项</button>}
        {shared.handed.newest && <button type="button" className="if-edit-all" onClick={() => void shared.takeBack()}>撤回刚交给助手的</button>}
        {total > 1 && <button type="button" className="if-edit-all" onClick={() => { trials.change('drop', () => []); list(false) }}>全部撤掉</button>}</div>
    </Popover>}
  </>, slot)
  return <>{active && <div className="if-ui if-edit" ref={root}>
    <div ref={canvas} className="if-edit-canvas" role="application" tabIndex={0} aria-label="编辑页面。回车选中第一块，再按回车进入里面，方向键挪动，Alt 加 Shift 加方向键换顺序，Esc 退出"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={() => { down.current = null; mark(undefined); carry(false) }}
      style={{ cursor: near && fine && movable(details.get(picked[0]?.selector ?? '')) ? 'grab' : undefined }}
      onPointerLeave={() => point(null)} onClick={click} />
    <div className="if-edit-marks" aria-hidden="true">
      {state?.hover && hover && !picked.some(ref => ref.selector === hover.selector) && <i className="is-hover" style={boxed(state.hover)} />}
      {picked.length === 1 && itemFor(trials.here, picked[0]!)?.all && state?.group.map((box, i) => <i key={i} className="is-same" style={boxed(box)} />)}
      {chosen.map((detail, i) => detail && <i key={picked[i]!.selector} className="is-picked" style={boxed(detail.box)} />)}
      {gap && <i className="is-drop" style={boxed(gap)} />}
    </div>
    {fine && !narrow() && ready && picked.length === 1 && !typing && !before && <Handles key={picked[0]!.selector} detail={chosen[0]!} near={near} change={pull} end={release} tap={click} />}
    {typing && written && <textarea ref={field} className="if-edit-text" aria-label="改这段文字" rows={1} value={typing.draft} spellCheck={false}
      onChange={event => words(typing, event.target.value.replace(/\n/g, ' '))} onKeyDown={typingKey} onBlur={() => { type(null); trials.settle() }}
      style={{
        left: written.x, top: written.y, width: Math.max(written.w + 2, 40), height: Math.max(written.h, 18),
        fontFamily: written.family, fontSize: written.size, fontWeight: written.weight, fontStyle: written.slant, lineHeight: written.line,
        letterSpacing: written.spacing, textAlign: written.align as CSSProperties['textAlign'], textTransform: written.transform as CSSProperties['textTransform'],
        color: written.color, background: rgba(written.back).a < 1 ? 'white' : written.back,
      }} />}
    {ready && <aside ref={panel} className={'if-edit-panel' + (left !== undefined ? ' is-left' : '') + (before ? ' is-before' : '')} aria-label="元素样式"
      style={{ left, visibility: hidden || carrying ? 'hidden' : undefined, pointerEvents: passing ? 'none' : undefined }} inert={before}>
      <Panel details={order.map(i => chosen[i]!)} items={order.map(i => itemFor(trials.here, picked[i]!))} tokens={tokens} set={set} reset={reset}
        settle={trials.settle} all={all} parent={() => void walk('parent')} close={() => { clear(); canvas.current?.focus() }}
        swap={room && picked.length === 1 && chosen[0]!.picture ? file => void swap(file) : undefined} swapping={swapping} />
      {fault && <p className="if-edit-fault" role="alert">{fault}</p>}
    </aside>}
  </div>}
    {bar}
  </>
}
