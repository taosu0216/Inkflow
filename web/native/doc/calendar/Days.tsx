import type { CalendarItem } from '../../../../src/calendar'
import { dayOf, weekday } from '../days'
import { tint } from '../../mark'
import { Plus } from 'lucide-react'
import { useCalendar } from './context'
import { longDay, monthWeeks, shortDay } from './dates'
import { DraftLine } from './Draft'
import { Item } from './Item'
import { inOrder, onDay, Row } from './Row'

const weekdays = [...'一二三四五六日']

/** Weeks of day boxes, for two weeks or one month. */
export function Month({ weeks, month, max }: { weeks: string[][]; month?: string; max: number }) {
  return <div className="ink-cal-month" role="grid" aria-label="按天" data-tall={max > 3 || undefined}>
    <div className="ink-cal-weekdays" aria-hidden="true">{weekdays.map(name => <i key={name}>周{name}</i>)}</div>
    {weeks.map(days => <Row key={days[0]} days={days} month={month} max={max} />)}
  </div>
}

/** Three months at once. A day shows only a dot per todo; pressing it opens the day. */
export function Months({ months }: { months: string[] }) {
  const { items, today, cursor, point, peek, editing, open, show } = useCalendar()
  return <div className="ink-cal-months" role="grid" aria-label="三个月">
    {months.map(month => <div key={month}>
      <b>{dayOf(month).getMonth() + 1}月</b>
      <div className="ink-cal-mini">
        {weekdays.map(name => <i key={name} aria-hidden="true">{name}</i>)}
        {monthWeeks(month).flat().map(date => {
          if (date.slice(0, 7) !== month.slice(0, 7)) return <span key={date} />
          const found = inOrder(items.filter(item => onDay(item, date)))
          return <button type="button" key={date} role="gridcell" data-day={date} data-today={date === today || undefined} tabIndex={cursor.date === date ? 0 : -1}
            aria-label={longDay(date) + '，' + found.length + ' 件'} title={found.map(item => item.text).join('\n') || undefined} onFocus={() => point({ date })}
            onClick={event => {
              event.stopPropagation()
              peek(date, event.currentTarget)
              // An empty day has nothing to read, so it is ready to write on.
              if (editing && !found.length) show({ kind: 'draft', slot: { date }, text: '', pop: true, turn: (open?.kind === 'draft' ? open.turn : 0) + 1 })
            }}>
            {dayOf(date).getDate()}
            {found.length > 0 && <span aria-hidden="true">{found.slice(0, 3).map(item => <Dot key={item.id} item={item} />)}{found.length > 3 && '+'}</span>}
          </button>
        })}
      </div>
    </div>)}
  </div>
}

const Dot = ({ item }: { item: CalendarItem }) => <i data-done={item.done || undefined} style={item.who && { background: tint(item.who.name) }} />

/** Day after day down the page, for a screen too narrow for columns. */
export function List({ days }: { days: string[] }) {
  const { items, today, editing, open, show, cursor, point, focus } = useCalendar()
  return <div className="ink-cal-list" role="grid" aria-label="按天">
    {days.map(date => {
      const found = inOrder(items.filter(item => onDay(item, date)))
      const draft = open?.kind === 'draft' && !open.pop && open.slot.date === date ? open : undefined
      const write = () => show({ kind: 'draft', slot: { date }, text: '', turn: (draft?.turn ?? 0) + 1 })
      return <section key={date} data-today={date === today || undefined} data-empty={!found.length && !draft || undefined}>
        <button type="button" role="gridcell" className="ink-cal-date" data-day={date} tabIndex={cursor.date === date ? 0 : -1} aria-label={longDay(date) + '，' + found.length + ' 件'}
          onFocus={() => point({ date })} onClick={event => { event.stopPropagation(); if (editing) write() }}>{weekday(dayOf(date))}<b>{shortDay(date)}</b></button>
        {editing && <button type="button" className="ink-cal-add" aria-label={'在 ' + shortDay(date) + ' 添加待办'} onClick={event => { event.stopPropagation(); write() }}><Plus size={16} /></button>}
        {found.map(item => <Item key={item.id} item={item} date={date} where="list" shape="line" time={item.start && item.start + (item.finish ? '–' + item.finish : '')} />)}
        {draft && <DraftLine key="draft" draft={draft} back={() => { show(undefined); focus({ date }) }} />}
      </section>
    })}
  </div>
}

/** Everything on one day, in a window of its own. */
export function DayWindow({ date }: { date: string }) {
  const { items, editing, open, show } = useCalendar()
  const found = inOrder(items.filter(item => onDay(item, date)))
  const draft = open?.kind === 'draft' && open.pop && open.slot.date === date ? open : undefined
  return <>
    <b>{longDay(date)}</b>
    <div className="ink-cal-entries">
      {found.map(item => <Item key={item.id} item={item} date={date} where="day" shape="line" time={item.start && item.start + (item.finish ? '–' + item.finish : '')} />)}
    </div>
    {draft ? <DraftLine key="draft" draft={draft} back={() => show(undefined)} />
      : editing ? <button type="button" className="ink-item" onClick={() => show({ kind: 'draft', slot: { date }, text: '', pop: true, turn: 0 })}><Plus size={15} /><span>添加待办</span></button>
        : !found.length && <p>这一天没有待办。</p>}
  </>
}
