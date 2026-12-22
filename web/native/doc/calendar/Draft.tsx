import type { CSSProperties } from 'react'
import { clock } from '../../../../src/calendar'
import { useCalendar, type Draft, type Slot } from './context'
import { Face } from './people'
import { named, Write } from './Write'

/** The line being written, where the todo will be. Enter saves it and offers the next one. */
export function DraftLine({ draft, style, next, back }: { draft: Draft; style?: CSSProperties; next?: (slot: Slot) => Slot | undefined; back: () => void }) {
  const calendar = useCalendar(), { show, write, people } = calendar
  const { slot } = draft
  const when = slot.start === undefined ? '' : clock(slot.start) + '–' + clock(slot.finish!)
  return <div className="ink-cal-item ink-cal-draft" data-shape={when ? 'block' : 'line'} style={style} onClick={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}>
    <i className="ink-cal-tick" aria-hidden="true" />
    <span className="ink-cal-words">
      {when && <time>{when}</time>}
      <Write value={draft.text} who={draft.who} label={'新待办' + (when ? ' ' + when : '')} placeholder="待办" focus
        change={({ text, who }) => write(open => ({ ...open as Draft, text, who }))}
        submit={() => {
          if (!named(draft, people).text.trim()) return back()
          const following = next ? next(slot) : slot
          show(following && { kind: 'draft', slot: following, text: '', pop: draft.pop, turn: draft.turn + 1 })
        }}
        cancel={back} />
    </span>
    {draft.who && <span className="ink-cal-who" title={draft.who.name}><Face who={draft.who} /></span>}
  </div>
}
