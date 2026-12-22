import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { Check } from 'lucide-react'
import type { CalendarItem } from '../../../../src/calendar'
import { useCalendar, type Chosen } from './context'
import { Face } from './people'
import { Write } from './Write'

/** One todo as it is drawn: a tick, the words, and who does it. */
export function Item({ item, date, where, shape, style, time, from, on }: {
  item: CalendarItem
  /** The day this drawing of it belongs to. */
  date: string
  where: string
  shape: 'line' | 'bar' | 'block'
  style?: CSSProperties
  time?: string
  /** The sides where a bar goes on beyond its row. */
  from?: { before: boolean; after: boolean }
  /** What a drag on this drawing moves. */
  on?: 'days' | 'time'
}) {
  const calendar = useCalendar(), { editing, open, show, write, store, press, host } = calendar
  const view = where === 'day' ? 'day' : 'grid'
  const chosen = open?.kind === 'item' && open.id === item.id && open.view === view && open.date === date ? open : undefined
  const [root, hold] = useState<HTMLDivElement | null>(null)
  const dragged = useRef(false)
  const same = { kind: 'item', id: item.id, view, date } as const
  const select = (next: Partial<Chosen> = {}) => show({ ...same, typing: true, ...next })
  // The bar is drawn apart from the item, so it stays put when a change moves the item elsewhere.
  useLayoutEffect(() => { if (chosen && root) calendar.hold(root) }, [!!chosen, root])
  const words = chosen?.text ?? item.text
  const focus = () => requestAnimationFrame(() => root?.focus({ preventScroll: true }))
  const remove = () => { store.remove(item.id); show(undefined) }
  function down(event: PointerEvent) {
    dragged.current = false
    if (!editing || event.button || (event.target as Element).closest('button, textarea')) return
    // A finger scrolls the page. Dates are changed from the bar instead.
    if (event.pointerType === 'touch') return
    press(event, item, date, 'move', moved => { dragged.current = moved })
  }
  function click(event: React.MouseEvent) {
    event.stopPropagation()
    if (dragged.current || (event.target as Element).closest('button, textarea')) return
    if (!editing) return calendar.peek(date, root!)
    // The first touch only shows the bar, so the keyboard does not jump up.
    select({ typing: (event.nativeEvent as globalThis.PointerEvent).pointerType !== 'touch' || !!chosen })
  }
  const label = (item.done ? '已完成：' : '') + [item.start && item.start + (item.finish ? '–' + item.finish : ''), item.text, item.who?.name].filter(Boolean).join('，')
  return <div ref={hold} className="ink-cal-item" data-shape={shape} data-timed={item.start ? '' : undefined} data-done={item.done || undefined} data-chosen={chosen ? '' : undefined}
    data-more-before={from?.before || undefined} data-more-after={from?.after || undefined} data-item={item.id} data-date={date} style={style} title={chosen ? undefined : label}
    tabIndex={calendar.cursor.date === date ? 0 : -1} role="group" aria-label={label} onPointerDown={down} onClick={click}
    onKeyDown={event => {
      if (event.target !== event.currentTarget) return
      if (event.key === 'Enter' && editing) select()
      else if ((event.key === 'Delete' || event.key === 'Backspace') && editing) { remove(); calendar.focus({ date }) }
      else if (event.key === ' ' && editing) store.patch(item.id, { done: !item.done })
      else if (event.key === 'Escape') { show(undefined); calendar.focus({ date }) }
      else return
      event.preventDefault()
      event.stopPropagation()
    }}>
    <button type="button" className="ink-cal-tick" role="checkbox" aria-checked={!!item.done} aria-label={'完成 ' + item.text} disabled={!editing} tabIndex={-1}
      onPointerDown={event => event.preventDefault()} onClick={() => { store.patch(item.id, { done: !item.done }); if (!chosen) root?.focus({ preventScroll: true }) }}>{item.done && <Check size={10} strokeWidth={3.5} />}</button>
    <span className="ink-cal-words">
      {time && <time>{time}</time>}
      {chosen && editing && chosen.typing ? <Write value={words} who={item.who} label="待办内容" focus
        change={({ text, who }) => { write(open => ({ ...open as Chosen, text })); if (who !== item.who) store.patch(item.id, { who: who ?? null }) }}
        submit={() => { show({ ...same, typing: false }); focus() }}
        // Leaving keeps what was written, here and on a new line. Undo takes it back.
        cancel={() => { show({ ...same, typing: false }); focus() }}
        leave={back => {
          const first = host?.querySelector<HTMLElement>('.ink-cal-bar button')
          if (!back) first?.focus()
          return !back && !!first
        }} /> : <span>{words}</span>}
    </span>
    {item.who && (editing ? <button type="button" className="ink-cal-who" aria-label={'负责人：' + item.who.name} title={item.who.name} tabIndex={-1}
      onClick={event => { event.stopPropagation(); select({ typing: false, panel: 'who' }) }}><Face who={item.who} /></button>
      : <span className="ink-cal-who" title={item.who.name}><Face who={item.who} /></span>)}
    {editing && on === 'days' && !from?.after && <i className="ink-cal-stretch is-days" aria-hidden="true" onPointerDown={event => { event.stopPropagation(); press(event, item, date, 'days', moved => { dragged.current = moved }) }} />}
    {editing && on === 'time' && <i className="ink-cal-stretch is-time" aria-hidden="true" onPointerDown={event => { event.stopPropagation(); press(event, item, date, 'time', moved => { dragged.current = moved }) }} />}
  </div>
}
