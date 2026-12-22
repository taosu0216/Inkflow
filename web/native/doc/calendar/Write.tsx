import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { calendarLimits, type Who } from '../../../../src/calendar'
import { useCalendar } from './context'
import { Popup } from './Popup'
import { Choices, choices, useChoosing } from './people'

type Words = { text: string; who?: Who }
// An @ inside an address is not a call for a person.
const calling = /(?:^|[^\w.+-])@([^@\n]{0,30})$/

/** Takes a full name out of the words, for someone who typed it and went straight on. */
export function named({ text, who }: Words, people: { name: string; id?: string }[]): Words {
  // An @ that nobody was picked for is not part of the words.
  text = text.replace(/(^|\s)@\s*$/, '')
  for (const person of [...people].sort((a, b) => b.name.length - a.name.length)) {
    const at = text.indexOf('@' + person.name)
    if (at < 0 || /[\w.+-]/.test(text[at - 1] ?? '')) continue
    const before = text.slice(0, at), after = text.slice(at + person.name.length + 1)
    // A name in the middle of a sentence stays a word of it, or the sentence would lose its sense.
    const within = before.trim() && /^\S/.test(after)
    return { text: (before + (within ? person.name : '') + after).replace(/\s{2,}/g, ' '), who: { name: person.name, ...person.id !== undefined && { id: person.id } } }
  }
  return { text, who }
}

/** One line of a todo. Typing @ picks who does it. */
export function Write({ value, who, label, placeholder, focus, change, submit, cancel, leave }: {
  value: string
  who?: Who
  label: string
  placeholder?: string
  focus: boolean
  change: (words: Words) => void
  submit: () => void
  cancel: () => void
  leave?: (back: boolean) => boolean
}) {
  const { people, wantPeople, host } = useCalendar()
  const field = useRef<HTMLTextAreaElement>(null), list = useId()
  const [at, call] = useState<{ from: number; query: string }>()
  const options = at ? choices(at.query, people) : []
  useLayoutEffect(() => {
    const node = field.current!
    node.style.height = '0'
    node.style.height = node.scrollHeight + 'px'
  })
  useEffect(() => {
    if (!focus) return
    const node = field.current!
    node.focus({ preventScroll: true })
    node.setSelectionRange(node.value.length, node.value.length)
    node.scrollIntoView({ block: 'nearest' })
  }, [focus])
  function assign(from: number, to: number, person: Who, words = value) {
    const text = words.slice(0, from) + words.slice(to).replace(/^\s+/, '')
    // Put the caret back at once. A letter typed before the next frame would otherwise land elsewhere.
    field.current!.value = text
    field.current!.setSelectionRange(from, from)
    change({ text, who: person })
    call(undefined)
  }
  const choosing = useChoosing(options, choice => at && assign(at.from, at.from + at.query.length + 1, choice.who!), () => call(undefined))
  function typed(text: string, caret: number, composing: boolean) {
    const found = calling.exec(text.slice(0, caret)), query = found?.[1]
    // A space ends a name, unless a known name goes on after it.
    if (!composing && query !== undefined && /\S\s$/.test(query) && !people.some(person => person.name.startsWith(query))) {
      const name = query.trim(), known = people.find(person => person.name === name)
      if (!/\s/.test(name) && name.length <= 20) return assign(caret - query.length - 1, caret, known ? { name, ...known.id && { id: known.id } } : { name }, text)
    }
    change({ text, who })
    if (query === undefined) return call(undefined)
    wantPeople()
    call({ from: caret - query.length - 1, query })
    choosing.move(0)
  }
  return <>
    <textarea ref={field} className="ink-cal-field" rows={1} aria-label={label} placeholder={placeholder} value={value} maxLength={calendarLimits.text}
      role="combobox" aria-expanded={!!options.length} aria-autocomplete="list" aria-controls={options.length ? list : undefined} aria-activedescendant={options.length ? list + choosing.at : undefined}
      onChange={event => typed(event.target.value.replace(/[\r\n]+/g, ' '), event.target.selectionStart, (event.nativeEvent as InputEvent).isComposing)}
      onBlur={() => call(undefined)}
      onKeyDown={(event: KeyboardEvent) => {
        if (options.length && choosing.press(event)) return
        if (event.nativeEvent.isComposing || event.keyCode === 229) return event.stopPropagation()
        if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); submit() }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel() }
        else if (event.key === 'Tab') { if (leave?.(event.shiftKey)) event.preventDefault() }
        else if (event.key === 'Backspace' && !value && who) { event.preventDefault(); change({ text: value }) }
        // Keys that belong to the text must not move around the grid.
        if (!(event.metaKey || event.ctrlKey)) event.stopPropagation()
        else if (event.key.toLowerCase() === 'z' && value) event.stopPropagation()
      }} />
    {!!options.length && <Popup anchor={field.current} host={host} className="ink-menu ink-cal-menu" data-cal-part="">
      <Choices id={list} options={options} at={choosing.at} hover={choosing.move} pick={choice => at && assign(at.from, at.from + at.query.length + 1, choice.who!)} />
    </Popup>}
  </>
}
