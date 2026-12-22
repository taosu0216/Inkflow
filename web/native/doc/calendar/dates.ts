import type { Span } from '../../../../src/calendar'
import { dayOf, dayText, shift, weekday } from '../days'

export const spanNames: [Span, string][] = [['day', '1 天'], ['3days', '3 天'], ['week', '1 周'], ['2weeks', '2 周'], ['month', '1 个月'], ['3months', '3 个月']]

export const addDays = (date: string, days: number) => dayText(shift(dayOf(date), days))
/** Whole days from one date to another. Clock changes cannot shift the count. */
export const between = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
export const monday = (date: string) => addDays(date, -((dayOf(date).getDay() + 6) % 7))
export const monthStart = (date: string, step = 0) => { const day = dayOf(date); return dayText(new Date(day.getFullYear(), day.getMonth() + step, 1)) }
export const list = (from: string, count: number) => Array.from({ length: count }, (_, index) => addDays(from, index))

/** The first and last day a span shows when it is opened on `at`. */
export function range(span: Span, at: string): [string, string] {
  if (span === 'month' || span === '3months') return [monthStart(at), addDays(monthStart(at, span === 'month' ? 1 : 3), -1)]
  const first = span === 'week' || span === '2weeks' ? monday(at) : at
  return [first, addDays(first, { day: 0, '3days': 2, week: 6, '2weeks': 13 }[span])]
}

export function step(span: Span, at: string, way: 1 | -1) {
  if (span === 'month' || span === '3months') return monthStart(at, way * (span === 'month' ? 1 : 3))
  return addDays(at, way * { day: 1, '3days': 3, week: 7, '2weeks': 14 }[span])
}

/** Full weeks, Monday first, that cover one month. */
export function monthWeeks(month: string) {
  const first = monday(monthStart(month)), after = monthStart(month, 1)
  const weeks: string[][] = []
  for (let day = first; day < after; day = addDays(day, 7)) weeks.push(list(day, 7))
  return weeks
}

const parts = (date: string) => { const day = dayOf(date); return { year: day.getFullYear(), month: day.getMonth() + 1, date: day.getDate() } }
export const monthName = (date: string) => parts(date).year + '年' + parts(date).month + '月'
export const shortDay = (date: string) => parts(date).month + '月' + parts(date).date + '日'
export const longDay = (date: string) => shortDay(date) + ' ' + weekday(dayOf(date))

export function title(span: Span, at: string, today: string) {
  const [first, last] = range(span, at), a = parts(first), b = parts(last)
  if (span === 'month') return monthName(first)
  if (span === '3months') return monthName(first) + ' – ' + (a.year === b.year ? b.month + '月' : monthName(last))
  const year = (day: typeof a) => a.year !== b.year || day.year !== parts(today).year ? day.year + '年' : ''
  if (span === 'day') return year(a) + longDay(first)
  const end = a.year === b.year && a.month === b.month ? b.date + '日' : year(b) + shortDay(last)
  return year(a) + shortDay(first) + ' – ' + end
}

/** What people type for a time: 9, 930, 9:30, 21.15. */
export function typedTime(value: string) {
  const found = /^\s*(\d{1,2})(?:\s*[:：.点]?\s*(\d{2})?)?\s*$/.exec(value)
  if (!found) return
  const hour = Number(found[1]), minute = Number(found[2] ?? 0)
  return hour < 24 && minute < 60 ? hour * 60 + minute : hour === 24 && !minute ? 1440 : undefined
}
