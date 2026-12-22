import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Clock3, Trash2, UserRound } from 'lucide-react'
import { clock, minutes, type CalendarItem, type Who } from '../../../../src/calendar'
import { Calendar as DayPicker } from '../inline'
import { useCalendar, type Chosen } from './context'
import { addDays, between, longDay, shortDay, typedTime } from './dates'
import { Popup } from './Popup'
import { Choices, choices, Face, useChoosing } from './people'

/** The small bar over a chosen todo: who, when, and throwing it away. What they open sits under the todo. */
export function Bar({ item, chosen, anchor }: { item: CalendarItem; chosen: Chosen; anchor: HTMLElement }) {
  const { write, host, wantPeople, show, focus, store } = useCalendar()
  const bar = useRef<HTMLDivElement>(null), [drawn, hold] = useState<HTMLDivElement | null>(null)
  const panel = (next?: 'who' | 'when') => write(open => ({ ...open as Chosen, panel: chosen.panel === next ? undefined : next, typing: false }))
  useEffect(() => { if (chosen.panel === 'who') wantPeople() }, [chosen.panel === 'who'])
  function keys(event: KeyboardEvent) {
    // Undo goes on to the calendar.
    if (!event.metaKey && !event.ctrlKey) event.stopPropagation()
    if (event.key !== 'Escape') return
    event.preventDefault()
    if (chosen.panel) { panel(); bar.current?.querySelector('button')?.focus() }
    else { show(undefined); focus({ date: chosen.date }) }
  }
  const when = shortDay(item.date) + (item.end ? ' – ' + shortDay(item.end) : '') + (item.start ? ' ' + item.start : '')
  const around = { onClick: (event: React.MouseEvent) => event.stopPropagation(), onPointerDown: (event: React.PointerEvent) => event.stopPropagation(), onKeyDown: keys }
  return <>
    <Popup anchor={anchor} host={host} above className="ink-cal-window ink-cal-pop" data-cal-part="" {...around}>
      <div ref={node => { bar.current = node; hold(node) }} className="ink-cal-bar" role="toolbar" aria-label="待办">
        <button type="button" aria-expanded={chosen.panel === 'who'} aria-label={item.who ? '负责人：' + item.who.name : '指派负责人'} onClick={() => panel('who')}>
          {item.who ? <><Face who={item.who} /><span>{item.who.name}</span></> : <><UserRound size={15} /><span>指派</span></>}</button>
        <button type="button" aria-expanded={chosen.panel === 'when'} aria-label={'日期时间：' + when} onClick={() => panel('when')}><Clock3 size={15} /><span>{when}</span></button>
        <button type="button" aria-label="删除待办" title="删除" onClick={() => { store.remove(item.id); show(undefined); focus({ date: chosen.date }) }}><Trash2 size={15} /></button>
      </div>
    </Popup>
    {chosen.panel && <Popup anchor={anchor} host={host} clear={drawn} className="ink-cal-window ink-cal-pop" data-cal-part="" {...around}>
      {chosen.panel === 'who' ? <Assign current={item.who} pick={who => { store.patch(item.id, { who }); panel() }} close={() => panel()} />
        : <When item={item} />}
    </Popup>}
  </>
}

function Assign({ current, pick, close }: { current?: Who; pick: (who: Who | null) => void; close: () => void }) {
  const { people } = useCalendar()
  const [query, type] = useState(''), list = useId()
  const options = choices(query, people, current)
  const choosing = useChoosing(options, choice => pick(choice.who), close)
  return <div className="ink-cal-panel">
    <input autoFocus aria-label="找人或写名字" placeholder="找人或写名字" value={query} role="combobox" aria-expanded="true" aria-controls={list} aria-activedescendant={options.length ? list + choosing.at : undefined}
      onChange={event => { type(event.target.value); choosing.move(0) }} onKeyDown={event => { choosing.press(event) }} />
    <Choices id={list} options={options} at={choosing.at} current={current} hover={choosing.move} pick={choice => pick(choice.who)} />
  </div>
}

/** A time written as text. The browser's own time boxes are grey and differ everywhere. */
function Time({ label, value, set }: { label: string; value?: string; set: (minute?: number) => void }) {
  const [text, type] = useState(value ?? '')
  useEffect(() => type(value ?? ''), [value])
  function save() {
    if (text.trim() === (value ?? '')) return
    if (!text.trim()) return set(undefined)
    const minute = typedTime(text)
    if (minute === undefined) type(value ?? '')
    else set(minute)
  }
  return <input aria-label={label} placeholder={label} inputMode="numeric" size={5} value={text} onChange={event => type(event.target.value)} onBlur={save}
    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); save() } }} />
}

function When({ item }: { item: CalendarItem }) {
  const { store, moved } = useCalendar()
  const [picking, pick] = useState<'date' | 'end'>()
  const days = item.end ? between(item.date, item.end) : 0
  function choose(value: string) {
    // A new first day keeps the length. A last day before the first one moves the first.
    if (picking === 'date') store.patch(item.id, { date: value, end: days ? addDays(value, days) : null })
    else if (value <= item.date) store.patch(item.id, { date: value, end: null })
    else store.patch(item.id, { end: value })
    if (picking === 'date' || value <= item.date) moved(value)
    pick(undefined)
  }
  function start(minute?: number) {
    if (minute === undefined) return store.patch(item.id, { start: null, finish: null })
    const at = Math.min(minute, 1439), long = item.start && item.finish ? Math.max(30, minutes(item.finish) - minutes(item.start)) : 60
    store.patch(item.id, { start: clock(at), finish: clock(Math.min(1440, at + long)) })
  }
  function finish(minute?: number) {
    if (minute === undefined) return store.patch(item.id, { finish: null })
    const from = item.start ? minutes(item.start) : Math.max(0, minute - 60)
    // An end before the start means the next morning.
    store.patch(item.id, { start: clock(from), finish: clock(minute), ...!item.end && minute <= from && { end: addDays(item.date, 1) } })
  }
  return <div className="ink-cal-panel ink-cal-when">
    <div>
      <button type="button" aria-expanded={picking === 'date'} aria-label={'日期 ' + longDay(item.date)} onClick={() => pick(picking === 'date' ? undefined : 'date')}>{longDay(item.date)}</button>
      <span>至</span>
      <button type="button" aria-expanded={picking === 'end'} aria-label={'结束日期 ' + longDay(item.end ?? item.date)} onClick={() => pick(picking === 'end' ? undefined : 'end')}>{item.end ? longDay(item.end) : '当天'}</button>
    </div>
    {picking && <DayPicker key={picking} value={picking === 'end' ? item.end ?? item.date : item.date} pick={choose} close={() => pick(undefined)} />}
    <div>
      <Time label="开始时间" value={item.start} set={start} />
      <span>–</span>
      <Time label="结束时间" value={item.finish} set={finish} />
      {item.start && <button type="button" onClick={() => start(undefined)}>全天</button>}
    </div>
  </div>
}
