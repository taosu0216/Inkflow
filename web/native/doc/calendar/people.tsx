import { useState, type KeyboardEvent } from 'react'
import { Check } from 'lucide-react'
import type { Who } from '../../../../src/calendar'
import { findPeople, type Person } from '../people'
import { agentLogo } from '../../logos'
import { tint } from '../../mark'

export function Face({ who }: { who: Who }) {
  const logo = who.id === 'agent' ? agentLogo(who.name) : undefined
  return logo ? <img className="ink-cal-face" src={logo} alt="" draggable={false} />
    : <b className="ink-cal-face" aria-hidden="true" style={{ background: tint(who.name) }}>{who.id === 'agent' ? 'AI' : Array.from(who.name)[0]}</b>
}

export type Choice = { who: Who | null; label: string }

/** People that the typed words may mean, then the words themselves as a new name. */
export function choices(query: string, people: Person[], current?: Who): Choice[] {
  const text = query.trim(), found = findPeople(text, people).slice(0, 7)
  const exact = found.some(person => person.name === text)
  // Chinese has no spaces between words. A known name with more words after it is that person, not a new one.
  const longer = people.some(person => text.length > person.name.length && text.startsWith(person.name))
  return [
    ...found.map(person => ({ who: { name: person.name, ...person.id !== undefined && { id: person.id } }, label: person.name })),
    ...text && !exact && !longer && text.length <= 20 && !/\s/.test(text) ? [{ who: { name: text }, label: '指派给「' + text + '」' }] : [],
    ...current && !text ? [{ who: null, label: '不指派' }] : [],
  ]
}

/** The keys of a list whose caret stays in a text field. */
export function useChoosing(options: Choice[], pick: (choice: Choice) => void, close: () => void) {
  const [index, move] = useState(0)
  const at = Math.min(index, Math.max(0, options.length - 1))
  function press(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return false
    if (event.key === 'Escape') close()
    else if (!options.length) return false
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') move((at + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
    else if (event.key === 'Enter' || event.key === 'Tab') pick(options[at])
    else return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  return { at, press, move }
}

export function Choices({ id, options, at, current, hover, pick }: { id: string; options: Choice[]; at: number; current?: Who; hover: (index: number) => void; pick: (choice: Choice) => void }) {
  return <div role="listbox" id={id} aria-label="指派给">
    {options.map((option, index) => <div key={option.label + (option.who?.id ?? '')} id={id + index} role="option" aria-selected={index === at} className="ink-item"
      onPointerMove={() => hover(index)} onPointerDown={event => event.preventDefault()} onClick={() => pick(option)}>
      {option.who ? <Face who={option.who} /> : <b className="ink-cal-face is-empty" aria-hidden="true" />}<span>{option.label}</span>
      {current && option.who?.name === current.name && <Check size={15} />}
    </div>)}
  </div>
}
