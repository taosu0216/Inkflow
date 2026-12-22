import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react'
import { clock, minutes, settleItem, type Span } from '../../../../src/calendar'
import { DocumentContext } from '../blocks'
import { dayText } from '../days'
import { usePeople } from '../people'
import { Bar } from './Bar'
import { CalendarContext, type Calendar, type Chosen, type Cursor, type Open } from './context'
import { addDays, between, list, monthStart, monthWeeks, range, spanNames, step, title } from './dates'
import { DayWindow, List, Month, Months } from './Days'
import { dragItem, type Drag } from './drag'
import { Hours } from './Hours'
import { fresh } from './insert'
import { Popup } from './Popup'
import { calendarStore } from './store'
import { named } from './Write'

/** Below this width, columns are too narrow to hold words. */
const narrowest = 560

export function CalendarView({ node, editor, getPos, selected }: ReactNodeViewProps) {
  const { editing, room } = useContext(DocumentContext)
  const id = String(node.attrs.id), from = String(node.attrs.from ?? dayText(new Date()))
  const span = (spanNames.find(([name]) => name === node.attrs.span)?.[0] ?? 'week') as Span
  const root = useRef<HTMLDivElement>(null)
  const [now, tick] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const today = dayText(now)

  // Where this reader is looking. Paging never changes the document.
  const [anchor, look] = useState<string>()
  const at = anchor ?? from
  const [first, last] = range(span, at)

  const [narrow, fit] = useState(false)
  useLayoutEffect(() => {
    const node = root.current!
    const measure = () => fit(node.clientWidth > 0 && node.clientWidth < narrowest)
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(node)
    return () => resized.disconnect()
  }, [])

  const [drag, preview] = useState<Drag>()
  const stored = useMemo(() => Array.from({ length: node.childCount }, (_, index) => settleItem(node.child(index).attrs, from)), [node, from])
  const items = drag ? stored.map(item => item.id === drag.id ? settleItem({ ...item, ...drag.patch }, from) : item) : stored

  const [wanted, want] = useState(false)
  const awareness = editor.extensionManager.extensions.find(extension => extension.name === 'collaborationCaret')?.options.provider?.awareness
  const people = usePeople(room, awareness, wanted)
  const store = useMemo(() => calendarStore(editor, getPos), [editor, getPos])

  const [open, set] = useState<Open>()
  const current = useRef<Open | undefined>(undefined)
  const apply = (next?: Open) => { current.current = next; set(next) }
  /** What was being written is saved before anything else opens. */
  function commit(was = current.current) {
    if (was?.kind === 'draft') {
      const { text, who } = named(was, people), { date, start, finish } = was.slot
      if (text.trim()) store.add({ text: text.trim(), date, ...start !== undefined && { start: clock(start), finish: clock(finish!) }, ...who && { who } })
    } else if (was?.kind === 'item' && was.text !== undefined) {
      const item = stored.find(item => item.id === was.id)
      if (!item || was.text === item.text) return
      // Only a name found in the words changes who does it. Someone may have assigned it meanwhile.
      const { text, who } = named({ text: was.text }, people)
      if (text.trim()) store.patch(was.id, { text: text.trim(), ...who && { who } })
      else store.remove(was.id)
    }
  }
  function show(next?: Open) {
    const was = current.current
    apply(next)
    commit(was)
    if (next?.kind === 'draft') {
      want(true)
      if (!next.pop) move({ date: next.slot.date, ...next.slot.start !== undefined && { hour: Math.floor(next.slot.start / 60) } })
    }
  }
  const write = (change: (open: Open) => Open) => { if (current.current) apply(change(current.current)) }
  useEffect(() => { if (!editing) apply(undefined) }, [editing])

  const [pointed, move] = useState<Cursor>({ date: today })
  const cursor = pointed.date >= first && pointed.date <= last ? pointed : { date: today >= first && today <= last ? today : first }

  const [peeked, peek] = useState<{ date: string; anchor: HTMLElement }>()
  const [menu, unfold] = useState<HTMLElement>()
  const [held, hold] = useState<HTMLElement>()
  const chosen = open?.kind === 'item' && editing ? items.find(item => item.id === open.id) : undefined
  function moved(date: string) {
    if (date < first || date > last) look(date)
    peek(undefined)
    write(open => ({ ...open as Chosen, view: 'grid', date }))
  }
  const close = () => { show(undefined); peek(undefined) }

  const latest = useRef(close)
  latest.current = close
  // Moving to another work counts as pressing elsewhere: the line being written is kept.
  useEffect(() => {
    const keep = () => latest.current()
    addEventListener('inkflow:leaving', keep)
    return () => removeEventListener('inkflow:leaving', keep)
  }, [])

  useEffect(() => {
    if (!open && !peeked && !menu) return
    const outside = (event: Event) => {
      const target = event.target as Element
      if (target.closest('[data-cal-part]')) return
      if (menu && !menu.contains(target)) unfold(undefined)
      if (!root.current!.contains(target)) latest.current()
      else if (!target.closest('.ink-cal-item, [data-day], .ink-cal-column')) { peek(undefined); if (current.current?.kind === 'item') latest.current() }
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [!!open, peeked, menu])

  // A calendar fresh from the menu is ready for today's first todo.
  useEffect(() => {
    if (fresh.id !== id || !editing) return
    fresh.id = ''
    show({ kind: 'draft', slot: { date: today }, text: '', turn: 0 })
  }, [])

  function focusCell(next: Cursor) {
    const find = () => {
      const cells = [...root.current?.querySelectorAll<HTMLElement>('[data-day="' + next.date + '"][role="gridcell"]') ?? []]
      return cells.find(cell => cell.dataset.hour === (next.hour === undefined ? undefined : String(next.hour)))
    }
    move(next)
    // At once where the box is already drawn, so that keys pressed quickly do not miss. Paging draws it a moment later.
    const cell = find()
    if (cell) cell.focus()
    else requestAnimationFrame(() => (find() ?? root.current?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]'))?.focus())
  }
  const value: Calendar = {
    id, items, editing, today, now: now.getHours() * 60 + now.getMinutes(), narrow, store, open, show, write, cursor, people,
    point: move, focus: focusCell,
    wantPeople: () => want(true),
    host: root.current?.closest<HTMLElement>('.ink-native') ?? null,
    // A count of hidden items goes away as items change. The day box under it stays.
    peek: (date, anchor) => { move({ date }); peek({ date, anchor: anchor.parentElement?.querySelector<HTMLElement>(':scope > .ink-cal-cell[data-day="' + date + '"]') ?? anchor }) },
    hold, moved,
    press: (event, item, date, mode, done) => dragItem(root.current!, event, item, date, mode, preview, ({ id, patch }) => {
      store.patch(id, patch)
      // The keyboard comes along, so that undo works right away.
      focusCell({ date: patch.date ?? date, ...patch.start && { hour: Math.floor(minutes(patch.start) / 60) } })
    }, done),
  }

  const hours = span === 'day' || span === '3days' || span === 'week' && !narrow
  const listed = narrow && !hours && span !== '3months'
  function turn(way: 1 | -1) { show(undefined); peek(undefined); look(step(span, at, way)) }

  function keys(event: KeyboardEvent) {
    const target = event.target as HTMLElement, key = event.key, field = target.closest<HTMLTextAreaElement>('textarea, input')
    if ((event.metaKey || event.ctrlKey) && ['z', 'y'].includes(key.toLowerCase())) {
      // Words still being typed are the field's to undo.
      if (field?.value || !editing) return
      event.preventDefault()
      if (key.toLowerCase() === 'y' || event.shiftKey) editor.commands.redo()
      else editor.commands.undo()
      return
    }
    if (field || event.defaultPrevented) return
    const cell = target.closest<HTMLElement>('[role="gridcell"], .ink-cal-item')
    if (!cell) return
    const date = cell.dataset.day ?? cell.dataset.date!, hour = cell.dataset.hour === undefined ? undefined : Number(cell.dataset.hour)
    if (key.startsWith('Arrow')) {
      event.preventDefault()
      let next: Cursor = { date, hour }
      const across = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0, down = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0
      if (across) next.date = addDays(date, across)
      else if (!hours) next.date = addDays(date, down * (listed ? 1 : 7))
      else {
        const shown = [...root.current!.querySelectorAll<HTMLElement>('.ink-cal-column:first-child [data-hour]')].map(node => Number(node.dataset.hour))
        next = hour === undefined ? down > 0 ? { date, hour: shown[0] } : next : down < 0 && hour === shown[0] ? { date } : { date, hour: Math.max(0, Math.min(23, hour + down)) }
      }
      if (next.date < first || next.date > last) look(next.date)
      focusCell(next)
    } else if (key === 'Escape') {
      event.preventDefault()
      if (peeked) return peek(undefined)
      const pos = getPos()
      if (pos !== undefined) editor.chain().focus().setNodeSelection(pos).run()
    } else if ((key === 'Backspace' || key === 'Delete') && editing) {
      event.preventDefault()
      if (!node.childCount) store.drop()
    }
  }

  const fold = (focus = true) => { if (focus) menu?.focus(); unfold(undefined) }

  return <NodeViewWrapper className="ink-cal-block" contentEditable={false} data-selected={selected || undefined}>
    <div ref={root} className="ink-cal" data-cal={id} data-span={span} data-editing={editing || undefined} data-narrow={narrow || undefined} onKeyDown={keys}
      onBlur={event => {
        const next = event.relatedTarget as Element | null
        if (next && !root.current!.contains(next) && !next.closest('[data-cal-part]')) close()
      }}>
      <div className="ink-cal-head">
        <b aria-live="polite">{title(span, at, today)}</b>
        <button type="button" className="ink-cal-turn" aria-label="往前" title="往前" onClick={() => turn(-1)}><ChevronLeft size={17} /></button>
        <button type="button" className="ink-cal-turn" aria-label="往后" title="往后" onClick={() => turn(1)}><ChevronRight size={17} /></button>
        <button type="button" onClick={() => { show(undefined); peek(undefined); look(today); move({ date: today }) }}>今天</button>
        <span />
        {editing && <button type="button" className="ink-cal-range" data-cal-part="" aria-haspopup="menu" aria-expanded={!!menu} aria-label={'范围：' + spanNames.find(([name]) => name === span)![1]}
          onClick={event => { show(undefined); peek(undefined); unfold(menu ? undefined : event.currentTarget) }}>{spanNames.find(([name]) => name === span)![1]}<ChevronDown size={14} /></button>}
      </div>
      <CalendarContext.Provider value={value}>
        {span === '3months' ? <Months months={[first, monthStart(first, 1), monthStart(first, 2)]} />
          : listed ? <List days={list(first, between(first, last) + 1)} />
            : hours ? <Hours days={list(first, between(first, last) + 1)} />
              : span === '2weeks' ? <Month weeks={[list(first, 7), list(addDays(first, 7), 7)]} max={6} />
                : <Month weeks={monthWeeks(first)} month={first} max={3} />}
        {peeked && <Popup anchor={peeked.anchor.isConnected ? peeked.anchor : root.current} host={value.host} className="ink-cal-window ink-cal-day" data-cal-part="" role="dialog" aria-label="这一天"
          onPointerDown={event => event.stopPropagation()}
          onKeyDown={event => {
            // Undo goes on to the calendar.
            if (!event.metaKey && !event.ctrlKey) event.stopPropagation()
            if (event.key !== 'Escape') return
            show(undefined)
            peek(undefined)
            focusCell({ date: peeked.date })
          }}>
          <DayWindow date={peeked.date} />
        </Popup>}
        {open?.kind === 'item' && chosen && held && <Bar item={chosen} chosen={open} anchor={held} />}
      </CalendarContext.Provider>
      {menu && <Popup anchor={menu} host={value.host} side="end" className="ink-menu ink-cal-ranges" data-cal-part="" role="menu" aria-label="范围"
        onKeyDown={event => {
          event.stopPropagation()
          if (event.key === 'Escape') return fold()
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          const ranges = [...event.currentTarget.querySelectorAll<HTMLElement>('button')]
          const index = ranges.indexOf(document.activeElement as HTMLElement)
          ranges[(index + (event.key === 'ArrowDown' ? 1 : ranges.length - 1)) % ranges.length]?.focus()
        }}>
        {spanNames.map(([name, label]) => <button type="button" key={name} role="menuitemradio" aria-checked={name === span} autoFocus={name === span} className="ink-item"
          onClick={() => {
            // Keep today in sight when the new range is shorter than the old one.
            look(today >= first && today <= last ? today : first)
            store.span(name)
            fold()
          }}><span>{label}</span>{name === span && <Check size={15} />}</button>)}
        <hr />
        <button type="button" role="menuitem" className="ink-item is-danger" onClick={() => { unfold(undefined); store.drop() }}><Trash2 size={15} /><span>删除日历</span></button>
      </Popup>}
    </div>
  </NodeViewWrapper>
}
