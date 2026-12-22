import { useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { clock, minutes, type CalendarItem } from '../../../../src/calendar'
import { dayOf, weekday } from '../days'
import { useCalendar, type Draft, type Slot } from './context'
import { longDay } from './dates'
import { DraftLine } from './Draft'
import { Item } from './Item'
import { Row } from './Row'

export const hourHeight = 44
const half = 30

const startOf = (item: CalendarItem) => minutes(item.start!)
const endOf = (item: CalendarItem) => Math.max(startOf(item) + half, item.finish ? minutes(item.finish) : startOf(item) + 60)

/** Items that share a time stand side by side. */
function lanes(items: CalendarItem[]) {
  const sorted = [...items].sort((a, b) => startOf(a) - startOf(b) || endOf(b) - endOf(a))
  const placed: { item: CalendarItem; lane: number; of: number }[] = []
  let group: typeof placed = [], ends: number[] = [], until = 0
  const close = () => { for (const entry of group) entry.of = ends.length; group = []; ends = [] }
  for (const item of sorted) {
    if (startOf(item) >= until) close()
    const free = ends.findIndex(end => end <= startOf(item)), lane = free < 0 ? ends.length : free
    ends[lane] = endOf(item)
    until = Math.max(until, endOf(item))
    const entry = { item, lane, of: 1 }
    group.push(entry)
    placed.push(entry)
  }
  close()
  return placed
}

/** The hours a set of days needs: the working day, stretched to reach anything earlier or later. */
export function hoursFor(items: CalendarItem[], days: string[], open?: Draft, cursor?: number) {
  const timed = items.filter(item => item.start && !item.end && days.includes(item.date))
  const slot = open?.slot.start === undefined ? undefined : open.slot
  const first = Math.min(8, ...timed.map(item => Math.floor(startOf(item) / 60)), ...slot ? [Math.floor(slot.start! / 60)] : [], cursor ?? 8)
  const last = Math.max(20, ...timed.map(item => Math.ceil(endOf(item) / 60)), ...slot ? [Math.ceil(slot.finish! / 60)] : [], cursor === undefined ? 20 : cursor + 1)
  return [first, last] as const
}

function Column({ date, first, last, room }: { date: string; first: number; last: number
  /** How many can stand side by side and still be read. */
  room: number }) {
  const calendar = useCalendar(), { items, open, editing, today, now, cursor, show } = calendar
  const column = useRef<HTMLDivElement>(null), skip = useRef(false)
  const [sweep, mark] = useState<[number, number]>()
  const top = (minute: number) => (minute - first * 60) / 60 * hourHeight
  const at = (y: number) => Math.max(first * 60, Math.min(last * 60 - half, first * 60 + Math.floor((y - column.current!.getBoundingClientRect().top) / hourHeight * 2) * half))
  const timed = items.filter(item => item.start && !item.end && item.date === date)
  const draft = open?.kind === 'draft' && !open.pop && open.slot.start !== undefined && open.slot.date === date ? open : undefined
  const create = (start: number, finish: number) => show({ kind: 'draft', slot: { date, start, finish: Math.min(1440, finish) }, text: '', turn: 0 })
  /** The next free stretch of the same length, so what was just written stays in view. */
  function following(slot: Slot): Slot | undefined {
    const long = slot.finish! - slot.start!
    let start = slot.finish!
    for (const item of [...timed].sort((a, b) => startOf(a) - startOf(b))) if (startOf(item) < start + long && endOf(item) > start) start = endOf(item)
    return start < 1440 ? { date, start, finish: Math.min(1440, start + long) } : undefined
  }
  function drag(event: PointerEvent) {
    skip.current = false
    // A press on an item moves that item. Only empty hours are swept.
    if (!(event.target as Element).classList.contains('ink-cal-hour')) return
    if (!editing || event.button || event.pointerType === 'touch' || open?.kind === 'item') return
    const from = at(event.clientY), origin = event.clientY
    let swept: [number, number] | undefined
    const move = (next: globalThis.PointerEvent) => {
      if (!swept && Math.abs(next.clientY - origin) < 8) return
      const to = at(next.clientY)
      swept = [Math.min(from, to), Math.max(from, to) + half]
      mark(swept)
    }
    const end = (next: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      mark(undefined)
      if (!swept || next.type === 'pointercancel') return
      skip.current = true
      create(...swept)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  function press(event: MouseEvent<HTMLButtonElement>, hour: number) {
    event.stopPropagation()
    if (skip.current) { skip.current = false; return }
    if (open?.kind === 'item' && event.detail) return show(undefined)
    if (!editing) return calendar.peek(date, event.currentTarget)
    const start = event.detail ? at(event.clientY) : hour * 60
    create(start, start + 60)
  }
  const placed = lanes(timed)
  // When more share a time than the column can hold, the last place counts the rest.
  const crowded = placed.filter(entry => entry.of > room && entry.lane >= room - 1)
  return <div ref={column} className="ink-cal-column" data-column={date} data-today={date === today || undefined} onPointerDown={drag}>
    {Array.from({ length: last - first }, (_, index) => first + index).map(hour => <button type="button" key={hour} role="gridcell" className="ink-cal-hour"
      data-day={date} data-hour={hour} tabIndex={cursor.date === date && cursor.hour === hour ? 0 : -1} aria-label={longDay(date) + ' ' + hour + ':00'}
      style={{ height: hourHeight }} onFocus={() => calendar.point({ date, hour })} onClick={event => press(event, hour)} />)}
    {placed.filter(entry => !crowded.includes(entry)).map(({ item, lane, of }) => {
      const long = endOf(item) - startOf(item), wide = Math.min(of, room)
      return <Item key={item.id} item={item} date={date} where="hours" shape="block" on="time" time={item.start + (item.finish ? '–' + item.finish : '')}
        style={{ top: top(startOf(item)), height: long / 60 * hourHeight - 2, left: lane / wide * 100 + '%', width: 'calc(' + 100 / wide + '% - 3px)', ...long < 45 && { '--short': 1 } as object }} />
    })}
    {crowded.length > 0 && <button type="button" className="ink-cal-more is-timed" style={{ top: top(Math.min(...crowded.map(entry => startOf(entry.item)))), left: (room - 1) / room * 100 + '%', width: 'calc(' + 100 / room + '% - 3px)' }}
      onClick={event => { event.stopPropagation(); calendar.peek(date, event.currentTarget) }}>+{crowded.length}</button>}
    {sweep && <div className="ink-cal-sweep" style={{ top: top(sweep[0]), height: top(sweep[1]) - top(sweep[0]) }}>{clock(sweep[0])}–{clock(sweep[1])}</div>}
    {draft && <DraftLine key="draft" draft={draft} next={following} style={{ top: top(draft.slot.start!), minHeight: (draft.slot.finish! - draft.slot.start!) / 60 * hourHeight - 2 }}
      back={() => { show(undefined); calendar.focus({ date, hour: Math.floor(draft.slot.start! / 60) }) }} />}
    {date === today && now >= first * 60 && now < last * 60 && <i className="ink-cal-now" style={{ top: top(now) }} />}
  </div>
}

/** One, three or seven days by the hour, with a line on top for things without a time. */
export function Hours({ days }: { days: string[] }) {
  const { items, open, today, cursor } = useCalendar()
  const [first, last] = hoursFor(items, days, open?.kind === 'draft' && !open.pop ? open : undefined, days.includes(cursor.date) ? cursor.hour : undefined)
  const columns = { gridTemplateColumns: 'repeat(' + days.length + ', minmax(0, 1fr))' }
  return <div className="ink-cal-hours" role="grid" aria-label="按小时">
    <div className="ink-cal-heads" style={columns} aria-hidden="true">
      {days.map(date => <div key={date} data-today={date === today || undefined}>{weekday(dayOf(date))}<b>{dayOf(date).getDate()}</b></div>)}
    </div>
    <span className="ink-cal-label">全天</span>
    <Row days={days} max={3} hours />
    <div className="ink-cal-scale" aria-hidden="true">{Array.from({ length: last - first }, (_, index) => <span key={index} style={{ height: hourHeight }}>{index ? first + index + ':00' : ''}</span>)}</div>
    <div className="ink-cal-columns" style={columns}>{days.map(date => <Column key={date} date={date} first={first} last={last} room={days.length > 3 ? 2 : 4} />)}</div>
  </div>
}
