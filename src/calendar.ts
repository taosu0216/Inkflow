/** A calendar in a document. Each todo is a node of its own, so two people never overwrite each other's. */
import { ContentError } from './errors.ts'
import { isDay, isReference } from './review.ts'

export const spans = ['day', '3days', 'week', '2weeks', 'month', '3months'] as const
export type Span = typeof spans[number]
export const calendarLimits = { items: 500, text: 500, name: 60 }

export type Who = { name: string; id?: string }
/** Times are the clock readings people wrote. They are never moved between time zones. */
export type CalendarItem = { id: string; text: string; date: string; end?: string; start?: string; finish?: string; done?: boolean; who?: Who }
export type CalendarBlock = { type: 'calendar'; id: string; span: Span; from: string; items: CalendarItem[] }
type Fields = Record<string, unknown>

export const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
export const clock = (value: number) => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')
const isTime = (value: unknown): value is string => typeof value === 'string' && /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(value)

const shown = (value: unknown) => value === undefined ? '现在没有填写' : '收到 ' + String(JSON.stringify(value)).slice(0, 60)
function check(value: unknown, message: string): asserts value { if (!value) throw new ContentError(message) }
function record(value: unknown, allowed: string[]): Fields {
  check(value && typeof value === 'object' && !Array.isArray(value), '请填写 JSON 对象，' + shown(value) + '。')
  const extra = Object.keys(value).find(key => !allowed.includes(key))
  check(extra === undefined, '无法识别字段 ' + extra + '。可用字段有 ' + allowed.join('、') + '。')
  return value as Fields
}
const reference = (value: unknown, field: string) => {
  if (value === undefined) return crypto.randomUUID().slice(0, 8)
  check(isReference(value), field + ' 用 1 至 40 个字母、数字、横线或下划线。')
  return value as string
}

export const itemFields = ['id', 'text', 'date', 'end', 'start', 'finish', 'done', 'who']

/** An item as an author writes it. */
function writtenItem(input: unknown, index: number): CalendarItem {
  const place = 'items[' + index + ']：'
  const item = record(input, itemFields)
  check(typeof item.text === 'string' && item.text.trim() && item.text.length <= calendarLimits.text && !/[\r\n]/.test(item.text), place + 'text 请写 1 至 ' + calendarLimits.text + ' 个字，不换行，' + shown(item.text) + '。')
  check(isDay(item.date), place + 'date 请写成 2026-01-31，' + shown(item.date) + '。')
  check(item.end === undefined || isDay(item.end) && item.end >= item.date, place + 'end 请写成 2026-01-31，并且不早于 date。')
  for (const name of ['start', 'finish']) check(item[name] === undefined || isTime(item[name]), place + name + ' 请写成 09:00，' + shown(item[name]) + '。')
  check(item.start !== '24:00', place + 'start 最晚是 23:59。')
  check(item.finish === undefined || item.start !== undefined, place + '有 finish 时也要写 start。')
  const overnight = item.end !== undefined && item.end > item.date
  check(item.finish === undefined || overnight || (item.finish as string) > (item.start as string), place + 'finish 要晚于 start。跨过半夜时用 end 写结束那一天。')
  check(item.done === undefined || typeof item.done === 'boolean', place + 'done 请填写 true 或 false。')
  let who: Who | undefined
  if (item.who !== undefined) {
    const person = record(item.who, ['name', 'id'])
    check(typeof person.name === 'string' && person.name.trim() && person.name.trim().length <= calendarLimits.name && !/[\r\n]/.test(person.name), place + 'who.name 请写 1 至 ' + calendarLimits.name + ' 个字。')
    check(person.id === undefined || typeof person.id === 'string' && person.id.trim(), place + 'who.id 请填写成员编号。')
    who = { name: person.name.trim(), ...person.id !== undefined && { id: String(person.id).slice(0, 64) } }
  }
  return settleItem({ ...item, id: reference(item.id, 'id'), text: item.text.trim(), who }, item.date)
}

/** Two people can change two fields of one item at once. A pair that no longer agrees is read the sensible way. */
export function settleItem(value: Fields, fallback: string): CalendarItem {
  const date = isDay(value.date) ? value.date : fallback
  const end = isDay(value.end) && value.end > date ? value.end : undefined
  const start = isTime(value.start) && value.start < '24:00' ? value.start : undefined
  const finish = start && isTime(value.finish) && (end || value.finish > start) ? value.finish : undefined
  const who = value.who as Who | undefined | null
  return {
    id: String(value.id ?? ''), text: String(value.text ?? ''), date, ...end && { end }, ...start && { start }, ...finish && { finish },
    ...value.done === true && { done: true }, ...who?.name && { who: { name: String(who.name), ...who.id && { id: String(who.id) } } },
  }
}

export function readCalendar(input: unknown): CalendarBlock {
  const block = record(input, ['type', 'id', 'span', 'from', 'items'])
  const span = block.span === undefined ? 'week' : block.span
  check(spans.includes(span as Span), 'span 可用 ' + spans.join('、') + '，' + shown(span) + '。')
  check(isDay(block.from), 'from 请写成 2026-01-31，' + shown(block.from) + '。它是日历打开时停在哪一天。')
  const list = block.items === undefined ? [] : block.items
  check(Array.isArray(list) && list.length <= calendarLimits.items, 'items 请填写数组，最多 ' + calendarLimits.items + ' 件。')
  const items = list.map(writtenItem)
  check(new Set(items.map(item => item.id)).size === items.length, '同一张日历里 items 的 id 不能重复。')
  return { type: 'calendar', id: reference(block.id, 'id'), span: span as Span, from: block.from, items }
}

/** `since` says when someone was last assigned. Items are listed in that order, so a notice quotes the newest one. */
export function storedCalendar(attrs: Fields, items: Fields[]): CalendarBlock {
  const from = isDay(attrs.from) ? attrs.from : '2026-01-01'
  return {
    type: 'calendar', id: String(attrs.id ?? ''), span: spans.find(name => name === attrs.span) ?? 'week', from,
    items: [...items].sort((a, b) => Number(a.since ?? 0) - Number(b.since ?? 0)).map(item => settleItem(item, from)),
  }
}

export function dayLabel(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return month + '月' + day + '日 周' + '日一二三四五六'[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
}
export const timeLabel = ({ start, finish }: Pick<CalendarItem, 'start' | 'finish'>) => start ? start + (finish ? '–' + finish : '') : ''

/** One line that says which day and what. With `state`, also who and whether it is done. */
export function calendarLine(item: CalendarItem, state = false) {
  const when = [dayLabel(item.date) + (item.end ? ' 至 ' + dayLabel(item.end) : ''), timeLabel(item)].filter(Boolean).join(' ')
  const more = state ? [item.who && '@' + item.who.name, item.done && '已完成'].filter(Boolean).join('，') : ''
  return when + ' ' + item.text + (more ? '（' + more + '）' : '')
}

export const byTime = (a: CalendarItem, b: CalendarItem) => a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? '')
