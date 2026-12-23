import { useEffect, useRef, useState } from 'react'
import { agendaPaths, periods } from '../../../../src/connect/agenda'
import type { Look } from '../../../../src/live'
import { Pick } from '../../../shell/Pick'
import type { Catalog, Operation } from './connections'

type Input = Record<string, unknown>
type Calendar = { id: string; summary?: string }

/** The calendar's tool behind this operation, when it has a form of its own. */
export const agendaTool = ({ brand, tool }: Operation) => brand === 'googlecalendar' && tool && Object.hasOwn(agendaPaths, tool) ? tool : undefined
export const agendaLook = (tool: string): Look => ({ view: 'table', path: agendaPaths[tool], ...tool === 'list_calendars' && { fields: [{ key: 'summary', label: '日历' }] } })

/** Google marks no calendar as the main one. It carries the person's own address, and usually that as its name. */
const mainOf = (list: Calendar[]) => list.find(item => item.summary === item.id) ??
  list.find(item => item.id.includes('@') && !item.id.endsWith('.calendar.google.com'))
const lengths = [[30, '30 分钟'], [60, '1 小时'], [120, '2 小时']] as const

/** What a person can answer: which calendar and which days. Whatever else the tool takes is filled in here. */
function filled(tool: string, { calendar, period, minutes, query }: { calendar: string; period: string; minutes: number; query: string }): Input | undefined {
  const { from, until } = periods.find(item => item.value === period)!
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (tool === 'search_events') return query.trim() ? { query: query.trim(), pageSize: 50 } : undefined
  if (tool === 'suggest_time') return calendar ? { attendeeEmails: [calendar], startTime: '$now', endTime: until, timeZone, durationMinutes: minutes,
    preferences: { startHour: '09:00', endHour: '18:00', pageSize: 20 } } : undefined
  return { ...calendar && { calendarId: calendar }, startTime: from, endTime: until, timeZone, orderBy: 'startTime', pageSize: 100 }
}

export function AgendaForm({ tool, operation, catalog, input, read, change }: {
  tool: string; operation: Operation; catalog: Catalog; input?: Input
  read: (operation: Operation, input: Input) => Promise<unknown>
  /** Undefined while something is still missing. */
  change: (input: Input | undefined) => void
}) {
  const free = tool === 'suggest_time', words = tool === 'search_events'
  const [list, receive] = useState<Calendar[]>()
  const [values, fill] = useState(() => ({
    calendar: String((free ? (input?.attendeeEmails as string[] | undefined)?.[0] : input?.calendarId) ?? ''),
    period: periods.find(item => item.until === input?.endTime && (free || item.from === input?.startTime))?.value ?? '7',
    minutes: Number(input?.durationMinutes ?? 30), query: String(input?.query ?? ''),
  }))
  // The list of calendars arrives later and must not undo what was picked meanwhile.
  const latest = useRef(values)
  const set = (next: Partial<typeof values>) => { latest.current = { ...latest.current, ...next }; fill(latest.current); change(filled(tool, latest.current)) }
  useEffect(() => {
    let current = true
    if (!input) change(filled(tool, values))
    const source = words ? undefined : catalog.operations.find(item => item.account === operation.account && item.tool === 'list_calendars')
    // Without the list the main calendar can still be shown.
    if (source) void read(source, { pageSize: 250 }).then(answer => (answer as { calendars?: Calendar[] })?.calendars ?? [], () => []).then(found => {
      if (!current) return
      receive(found)
      const main = mainOf(found)
      if (free && !latest.current.calendar && main) set({ calendar: main.id })
    })
    else receive([])
    return () => { current = false }
  }, [])
  if (words) return <label><span>关键词</span><input value={values.query} placeholder="例如：周会" onChange={event => set({ query: event.target.value })} /></label>
  const main = list && mainOf(list), mine = free ? main?.id ?? '' : ''
  const choices = [{ value: mine, label: !list ? '正在读取…' : free && !main ? '没有读到日历' : '主日历' }, ...(list ?? []).filter(item => item !== main).map(item => ({ value: item.id, label: item.summary || item.id }))]
  if (values.calendar && !choices.some(item => item.value === values.calendar)) choices.push({ value: values.calendar, label: list ? '原来选的日历' : '正在读取…' })
  return <>
    <div className="ink-live-field">日历
      <Pick label="日历" value={values.calendar} choices={choices} change={calendar => set({ calendar })} /></div>
    <div className="ink-live-field">时间
      <Pick label="时间" value={values.period} choices={periods.map(({ value, label }) => ({ value, label }))} change={period => set({ period })} /></div>
    {free && <div className="ink-live-field">至少空多久
      <Pick label="至少空多久" value={String(values.minutes)} choices={lengths.map(([value, label]) => ({ value: String(value), label }))} change={minutes => set({ minutes: Number(minutes) })} /></div>}
    {free && <p>只找每天 9:00 到 18:00 之间的空闲。</p>}
  </>
}
