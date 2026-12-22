import type { CSSProperties } from 'react'
import { Pencil } from 'lucide-react'
import type { Awareness } from 'y-protocols/awareness'
import type { Doc, Transaction } from 'yjs'
import { AgentMark } from './toolbar'
import './presence.css'

export type Doing = 'type' | 'drag' | 'edit' | 'read' | 'comment'
export type Seat = { id: number; name: string; color: string; agent: boolean; doing?: Doing }
const words: Record<Doing, string> = { type: '正在输入', drag: '正在移动内容', edit: '正在改', read: '正在看', comment: '正在看评论' }
const busy = (seat: Seat) => seat.doing === 'type' || seat.doing === 'drag' || seat.doing === 'edit'

/** Everyone here, with what each one is doing shown on their picture. */
export function Presence({ seats, onPick }: { seats: Seat[]; onPick?: (id: number) => void }) {
  if (!seats.length) return null
  // Agents and busy people come last, where the caption begins.
  const shown = [...seats].sort((a, b) => Number(busy(a)) - Number(busy(b))).slice(-5), more = seats.length - shown.length, active = seats.filter(busy)
  const caption = active.length > 1 ? active.length + ' 位正在改' : active.length ? active[0].name + words[active[0].doing!] : ''
  return <div className="ink-crew" role="group" aria-label={'在线：' + seats.map(seat => seat.name + (seat.doing ? words[seat.doing] : '')).join('、')}>
    {more > 0 && <small>+{more}</small>}
    <span>{shown.map(seat => {
      const label = seat.name + (seat.doing ? words[seat.doing] : ''), props = { className: 'ink-face' + (seat.agent ? ' is-agent' : ''), 'data-doing': seat.doing, style: { '--c': seat.color } as CSSProperties, title: label }
      const inside = <>{seat.agent ? <AgentMark name={seat.name} /> : Array.from(seat.name)[0]}
        {!seat.agent && busy(seat) && <i aria-hidden="true">{seat.doing === 'drag' ? <Pencil size={9} strokeWidth={2.8} /> : <><u /><u /><u /></>}</i>}</>
      return onPick ? <button type="button" key={seat.id} {...props} aria-label={'查看 ' + seat.name + ' 的位置'} onClick={() => onPick(seat.id)}>{inside}</button> : <b key={seat.id} {...props}>{inside}</b>
    })}</span>
    {caption && <em role="status">{caption}</em>}
  </div>
}

/** Say what this person is doing. It stops a moment after the last change, so nobody looks busy for long. */
export function announce(doc: Doc, awareness: Awareness) {
  let timer: ReturnType<typeof setTimeout> | undefined, pressed = false, now: Doing | undefined
  const say = (doing?: Doing) => { if (doing !== now) { now = doing; awareness.setLocalStateField('doing', doing ?? null) } }
  const changed = (change: Transaction) => {
    // Work that arrives from others is not this person's.
    if (!change.local || !change.changed.size) return
    say(pressed ? 'drag' : 'type')
    clearTimeout(timer)
    timer = setTimeout(say, 1600)
  }
  const down = () => { pressed = true }, up = () => { pressed = false }
  doc.on('afterTransaction', changed)
  window.addEventListener('pointerdown', down, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  return () => {
    clearTimeout(timer)
    doc.off('afterTransaction', changed)
    window.removeEventListener('pointerdown', down, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', up, true)
  }
}
