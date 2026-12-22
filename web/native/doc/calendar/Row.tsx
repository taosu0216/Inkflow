import { minutes, type CalendarItem } from '../../../../src/calendar'
import { dayOf } from '../days'
import { useCalendar } from './context'
import { between, longDay, shortDay } from './dates'
import { DraftLine } from './Draft'
import { Item } from './Item'

export const onDay = (item: CalendarItem, date: string) => item.date <= date && date <= (item.end ?? item.date)
/** All-day first, then by the clock. Items with the same time keep the order they were written in. */
export const inOrder = (items: CalendarItem[]) => [...items].sort((a, b) => (a.start ? minutes(a.start) + 1 : 0) - (b.start ? minutes(b.start) + 1 : 0))

type Segment = { item: CalendarItem; first: number; last: number; lane: number }

/** Lays bars along a run of days, each as high up as it fits. */
function place(items: CalendarItem[], days: string[]) {
  const end = days.length - 1
  const segments = items.flatMap((item): Segment[] => {
    const first = between(days[0], item.date), last = between(days[0], item.end ?? item.date)
    return last < 0 || first > end ? [] : [{ item, first: Math.max(0, first), last: Math.min(end, last), lane: 0 }]
  })
  const time = ({ item }: Segment) => item.start ? minutes(item.start) + 1 : 0
  segments.sort((a, b) => a.first - b.first || (b.last - b.first) - (a.last - a.first) || time(a) - time(b))
  const lanes: number[] = []
  for (const segment of segments) {
    const free = lanes.findIndex(last => last < segment.first)
    segment.lane = free < 0 ? lanes.length : free
    lanes[segment.lane] = segment.last
  }
  return segments
}

/** A run of days with the todos on them: a week of a month, or the all-day line over the hours. */
export function Row({ days, month, max, hours }: {
  days: string[]
  /** Days outside this month are dimmed. Left out on the all-day line, which shows no day numbers. */
  month?: string
  max: number
  /** The hours below, when this is the all-day line over them. */
  hours?: boolean
}) {
  const calendar = useCalendar(), { items, open, editing, today, cursor } = calendar
  const segments = place(hours ? items.filter(item => !item.start || item.end) : items, days)
  const covering = days.map((_, col) => segments.filter(segment => segment.first <= col && col <= segment.last))
  // A crowded day keeps one line back to say how many more there are.
  const limit = covering.map(list => list.length > max ? max - 1 : max)
  const hidden = new Set(segments.filter(segment => limit.slice(segment.first, segment.last + 1).some(room => segment.lane >= room)))
  const shown = segments.filter(segment => !hidden.has(segment))
  const draft = open?.kind === 'draft' && !open.pop && open.slot.start === undefined && days.includes(open.slot.date) ? open : undefined
  const col = draft ? days.indexOf(draft.slot.date) : -1
  const taken = draft ? [...shown.filter(segment => segment.first <= col && col <= segment.last).map(segment => segment.lane), ...covering[col].some(segment => hidden.has(segment)) ? [max - 1] : []] : []
  const lane = taken.length ? Math.max(...taken) + 1 : 0
  const height = Math.max(1, ...shown.map(segment => segment.lane + 1), hidden.size ? max : 0, draft ? lane + 1 : 0)
  const head = hours ? '' : '28px '
  return <div className="ink-cal-row" data-hours={hours || undefined} style={{ gridTemplateColumns: 'repeat(' + days.length + ', minmax(0, 1fr))', gridTemplateRows: head + 'repeat(' + height + ', auto) minmax(' + (hours ? 6 : 8) + 'px, 1fr)' }}>
    {days.map((date, index) => <button type="button" key={date} role="gridcell" className="ink-cal-cell" style={{ gridColumn: index + 1, gridRow: '1 / -1' }}
      data-day={date} data-slot={hours ? 'allday' : 'day'} data-today={date === today || undefined} data-outside={month && date.slice(0, 7) !== month.slice(0, 7) || undefined}
      tabIndex={cursor.date === date && cursor.hour === undefined ? 0 : -1} aria-label={longDay(date) + (hours ? ' 全天' : '') + '，' + covering[index].length + ' 件'}
      onFocus={() => calendar.point({ date })}
      onClick={event => {
        event.stopPropagation()
        // With an item chosen, the first press elsewhere only lets go of it.
        if (open?.kind === 'item' && event.detail) return calendar.show(undefined)
        if (editing) calendar.show({ kind: 'draft', slot: { date }, text: '', turn: 0 })
        else calendar.peek(date, event.currentTarget)
      }}>
      {!hours && <span className="ink-cal-number">{dayOf(date).getDate() === 1 ? shortDay(date) : dayOf(date).getDate()}</span>}
    </button>)}
    {shown.map(({ item, first, last, lane }) => <Item key={item.id} item={item} date={days[first]} where={hours ? 'allday' : 'row'} on="days"
      shape={item.end ? 'bar' : 'line'} time={item.start} style={{ gridColumn: first + 1 + ' / ' + (last + 2), gridRow: lane + (hours ? 1 : 2) }}
      from={{ before: item.date < days[first], after: (item.end ?? item.date) > days[last] }} />)}
    {days.map((date, index) => {
      const more = covering[index].filter(segment => hidden.has(segment)).length
      return more > 0 && <button type="button" key={'more' + date} className="ink-cal-more" style={{ gridColumn: index + 1, gridRow: max + (hours ? 0 : 1) }}
        onClick={event => { event.stopPropagation(); calendar.peek(date, event.currentTarget) }}>还有 {more} 件</button>
    })}
    {draft && <DraftLine key="draft" draft={draft} style={{ gridColumn: col + 1, gridRow: lane + (hours ? 1 : 2) }}
      back={() => { calendar.show(undefined); calendar.focus({ date: draft.slot.date }) }} />}
  </div>
}
