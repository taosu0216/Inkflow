/** Google Calendar in a document. Its tools take exact moments and answer with nested ones. A block instead keeps
 * a period which moves with the day it is opened on, and its answer is drawn as an agenda. The form and the
 * server share these rules. Everything here is plain data. */
import type { Shaped } from '../live'

type Fields = Record<string, unknown>
const isObject = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value)

/** Name, start and end. The end is the first moment after the period, as Google reads it. */
export const periods: { value: string; label: string; from: string; until: string }[] = [
  { value: 'today', label: '今天', from: '$today', until: '$today+1' },
  { value: 'week', label: '这周', from: '$week', until: '$week+7' },
  { value: '7', label: '未来 7 天', from: '$today', until: '$today+7' },
  { value: '30', label: '未来 30 天', from: '$today', until: '$today+30' },
]
/** Where each tool's answer keeps its list. Only these have a form and an agenda of their own. */
export const agendaPaths: Record<string, string> = { list_events: 'events', search_events: 'events', suggest_time: 'timeSlots', list_calendars: 'calendars' }

const fallback = 'Asia/Shanghai'
function zoneOf(input: unknown) {
  const zone = isObject(input) && typeof input.timeZone === 'string' ? input.timeZone : undefined
  try { if (zone) new Intl.DateTimeFormat('en', { timeZone: zone }); return zone } catch { return undefined }
}

/** The date and the clock which a moment has in a time zone. */
function local(moment: number, timeZone: string) {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(moment).map(({ type, value }) => [type, value]))
  return { date: part.year + '-' + part.month + '-' + part.day, clock: part.hour + ':' + part.minute }
}
const plus = (date: string, days: number) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)
/** Monday is 0. */
const weekday = (date: string) => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7

/** Turns `$today`, `$week` and `$now`, each with an optional `+days`, into the moments they mean now. */
export function resolvePeriod(input: Fields, now = Date.now()): Fields {
  const zone = zoneOf(input) ?? fallback
  return Object.fromEntries(Object.entries(input).map(([key, value]) => {
    const found = key === 'startTime' || key === 'endTime' ? /^\$(today|week|now)(?:\+(\d{1,3}))?$/.exec(String(value)) : null
    if (!found) return [key, value]
    const { date, clock } = local(now, zone), start = found[1] === 'week' ? plus(date, -weekday(date)) : date
    // Whole half hours, so that people who open the page together share one answer.
    const time = found[1] === 'now' ? clock.slice(0, 3) + (Number(clock.slice(3)) < 30 ? '00' : '30') : '00:00'
    return [key, plus(start, Number(found[2] ?? 0)) + 'T' + time + ':00']
  }))
}

type Point = { date: string; clock?: string }
/** A time with an offset is read in the block's own zone. One without is already local. */
function point(value: unknown, zone?: string): Point | undefined {
  if (!isObject(value)) return
  if (typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date)) return { date: value.date }
  const text = typeof value.dateTime === 'string' ? value.dateTime : ''
  const found = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(text)
  if (!found) return
  const moment = found[3] && zone ? Date.parse(text) : NaN
  return Number.isNaN(moment) ? { date: found[1], clock: found[2] } : local(moment, zone!)
}

function short(date: string, year: string) {
  const [y, month, day] = date.split('-')
  return (y === year ? '' : y + '年') + Number(month) + '月' + Number(day) + '日'
}
const named = (date: string, year: string) => short(date, year) + ' 周' + '一二三四五六日'[weekday(date)]

/** One row for each event or free slot, in the order of time. */
export function agenda(tool: string, data: unknown, input: unknown, now = Date.now()): Shaped | undefined {
  const list = isObject(data) && tool !== 'list_calendars' ? data[agendaPaths[tool]] : undefined
  // Google leaves out an empty list.
  if (!isObject(data) || tool === 'list_calendars' || !Object.hasOwn(agendaPaths, tool) || list !== undefined && !Array.isArray(list)) return
  const zone = zoneOf(input), year = local(now, zone ?? fallback).date.slice(0, 4), free = tool === 'suggest_time'
  // Asked for free time up to midnight, Google also answers with the day which begins then.
  const until = isObject(input) && typeof input.endTime === 'string' ? input.endTime.slice(0, 16).replace('T', '') : '~'
  const rows = (list ?? []).flatMap(item => {
    const start = isObject(item) && item.status !== 'cancelled' ? point(item.start, zone) : undefined
    if (!start || !isObject(item)) return []
    let end = point(item.end, zone) ?? start
    // The end of a whole-day event is the day after its last.
    if (!start.clock && end.date > start.date) end = { date: plus(end.date, -1) }
    const days = end.date > start.date, late = days && !!start.clock && end.date === plus(start.date, 1)
    const time = !start.clock ? '全天' : !end.clock || end.date === start.date && end.clock === start.clock ? start.clock
      : start.clock + '–' + (late ? '次日 ' : days ? short(end.date, start.date.slice(0, 4)) + ' ' : '') + end.clock
    const words = (value: unknown, limit: number) => typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null
    return [{
      at: start.date + (start.clock ?? ''), day: days && !start.clock ? short(start.date, year) + '至' + short(end.date, start.date.slice(0, 4)) : named(start.date, year), time,
      title: words(item.summary, 300) ?? '（没有标题）', place: words(item.location, 300),
    }]
  }).filter(row => !free || row.at < until).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0)
  if (!rows.length) return { view: 'text', text: free ? '这段时间没有空闲。' : tool === 'search_events' ? '没有找到相关的日程。' : '这段时间没有日程。' }
  const columns = [{ key: 'day', label: '日期' }, { key: 'time', label: '时间' }, ...free ? [] : [{ key: 'title', label: '日程' }],
    ...!free && rows.some(row => row.place) ? [{ key: 'place', label: '地点' }] : []]
  return { view: 'table', columns, total: rows.length, ...data.nextPageToken ? { more: true as const } : {}, rows: rows.slice(0, 200).map(row => columns.map(({ key }) => row[key as 'day'])) }
}
