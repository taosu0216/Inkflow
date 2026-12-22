import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent as Press } from 'react'
import { flushSync } from 'react-dom'
import { Check, ChevronLeft, ChevronRight, Search, type LucideIcon } from 'lucide-react'
import type { RoomSummary } from '../../src/platform'
import { workspaceApi as api } from '../workspace-api'
import type { Command } from './commands'
import { kindIcons } from './kinds'
import { Marked, match } from './match'
import { visits, type Visit } from './summon'
import { go } from './router'
import './palette.css'

type Found = RoomSummary & { excerpt?: string }
/** A work to open, or something to do. */
type Row = { key: string; label: string; icon: LucideIcon; hits: number[]; excerpt?: string; work?: string; action?: Command }

const address = (id: string) => '/room/' + id
const workRow = ({ id, title, kind }: Visit): Row => ({ key: 'work ' + id, label: title || '未命名', icon: kindIcons[kind], hits: [], work: id })
const actionRow = (action: Command): Row => ({ key: action.label, label: action.label, icon: action.icon, hits: [], action })
/** Later lists know better, and the order is that of the first. */
const unique = <T extends { id: string }>(...lists: T[][]) => [...new Map(lists.flat().map(item => [item.id, item])).values()]

/** Every work of this person, as the last opening read them, so the next one has them at once. */
let read: RoomSummary[] | undefined
// Whatever changes the space, a deletion among them, makes that reading old.
addEventListener('inkflow:space', () => { read = undefined })
// The server lists no more than this, so a longer history cannot be told from a work that is gone.
const most = 250

/** What was open lately, filled up with what changed last. */
function lately(works: RoomSummary[], all: boolean, current?: string) {
  const known = new Map(works.map(work => [work.id, work]))
  const opened = visits().flatMap((visit): Visit[] => known.has(visit.id) ? [known.get(visit.id)!] : all ? [] : [visit])
  const changed = [...works].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return unique<Visit>(opened, changed).filter(work => work.id !== current).slice(0, 5)
}

/** A name that holds the words comes first, then a text that holds them, then a name that only has the letters in order. */
function answers(word: string, works: Visit[], commands: Command[], found?: { word: string; rooms: Found[] }) {
  const asked = word.toLowerCase(), letters = asked.replace(/\s/g, '')
  const named = [...works.map(workRow), ...commands.map(actionRow)].flatMap(row => {
    const hit = match(row.label, word)
    // Typed out in full, a name is the one meant, ahead of longer names that hold it.
    if (hit?.whole) return [{ ...row, ...hit, score: row.label.toLowerCase() === asked ? 200 : hit.score }]
    const key = row.action?.keys?.split(' ').find(key => key.startsWith(letters))
    // One initial for each character, so the characters asked for can be shown.
    if (key) return [{ ...row, whole: true, score: 60, hits: key.length === row.label.replace('…', '').length ? Array.from(letters, (_, i) => i) : [] }]
    return hit ? [{ ...row, ...hit }] : []
  }).sort((a, b) => b.score - a.score)
  const whole = named.filter(row => row.whole), taken = new Set(whole.map(row => row.key))
  // Answers to fewer letters stay until the new ones arrive, as long as they still hold.
  const inside = (found?.rooms ?? []).filter(room => room.excerpt && !taken.has('work ' + room.id) && (found!.word === word || room.excerpt.toLowerCase().includes(asked)))
    .map(room => {
      // A document's text begins with its own name, which the row already says.
      const excerpt = room.excerpt!.startsWith(room.title) ? room.excerpt!.slice(room.title.length).trim() : room.excerpt
      return { ...workRow(room), excerpt }
    })
  const held = new Set(inside.map(row => row.key))
  return [...whole, ...inside, ...named.filter(row => !row.whole && !held.has(row.key))].slice(0, 50)
}

/** The words around a match, with the match in bold. */
function Excerpt({ text, word }: { text: string; word: string }) {
  const at = text.toLowerCase().indexOf(word.toLowerCase())
  return <em><Marked text={text} hits={at < 0 ? [] : Array.from({ length: word.length }, (_, i) => at + i)} /></em>
}

/** One field over one list: the works to open and the things to do. */
export default function Palette({ works: beside, current, commands, leave, close }: {
  /** What the list beside the work already has, to answer with before anything is read. */
  works?: RoomSummary[]
  current?: string
  commands: Command[]
  /** Before a work opened here takes the screen. */
  leave?: () => void
  close: () => void
}) {
  const [query, type] = useState('')
  const [picked, pick] = useState<string>()
  const [all, know] = useState(read)
  const [found, show] = useState<{ word: string; rooms: Found[] }>()
  const [did, say] = useState<string>()
  // The action whose own list is showing.
  const [inner, enter] = useState<string>()
  const box = useRef<HTMLDialogElement>(null), field = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null)
  const id = useId(), word = query.trim()
  const page = commands.find(command => command.label === inner && command.pages), title = page?.label.replace('…', '')

  // In front of the page, and back to where the keyboard was, with the caret where it was.
  useLayoutEffect(() => {
    const node = box.current!, from = document.activeElement as HTMLElement & { editor?: { view: { focus: () => void } } }
    node.showModal()
    field.current!.focus()
    return () => {
      node.close()
      if (from === document.body) return
      // A document knows its own selection better than the browser remembers it.
      if (from.isConnected) from.editor ? from.editor.view.focus() : from.focus({ preventScroll: true })
      else document.querySelector<HTMLElement>('.if-open')?.focus()
    }
  }, [])
  // A phone's keyboard covers the foot of the page without making the page any shorter.
  useEffect(() => {
    const view = window.visualViewport
    if (!view) return
    const fit = () => box.current?.style.setProperty('--seen', view.height + 'px')
    fit()
    view.addEventListener('resize', fit)
    return () => view.removeEventListener('resize', fit)
  }, [])
  useEffect(() => {
    let current = true
    api<{ rooms: RoomSummary[] }>('rooms').then(result => { read = result.rooms; if (current) know(result.rooms) }, () => { if (current) know([]) })
    return () => { current = false }
  }, [])
  useEffect(() => {
    if (!word || page) return show(undefined)
    let current = true
    const timer = setTimeout(() => api<{ rooms: Found[] }>('rooms?q=' + encodeURIComponent(word)).then(
      result => { if (current) show({ word, rooms: result.rooms }) }, () => { if (current) show({ word, rooms: [] }) }), 220)
    return () => { current = false; clearTimeout(timer) }
  }, [word, !!page])
  useEffect(() => {
    if (!did) return
    const timer = setTimeout(close, 900)
    return () => clearTimeout(timer)
  }, [did])

  const works = unique<RoomSummary>(all ?? [], beside ?? [])
  const sections: { name?: string; rows: Row[] }[] = page
    ? [{ rows: word ? answers(word, [], page.pages!) : page.pages!.map(actionRow) }]
    : word ? [{ rows: answers(word, unique<Visit>(found?.rooms ?? [], works), commands, found) }]
    : [{ name: '最近', rows: lately(works, !!all && all.length < most, current).map(workRow) }, { name: '操作', rows: commands.map(actionRow) }].filter(section => section.rows.length)
  const rows = sections.flatMap(section => section.rows)
  const at = Math.max(0, rows.findIndex(row => row.key === picked))

  useLayoutEffect(() => {
    if (at) document.getElementById(id + at)?.scrollIntoView({ block: 'nearest' })
    else list.current!.scrollTop = 0
  }, [at, word, inner])

  const turn = (to?: string, onto?: string) => {
    enter(to)
    type('')
    pick(onto)
  }
  // Back on the row that led there.
  const back = () => turn(undefined, inner)

  function run(row: Row | undefined, apart = false) {
    if (!row || did) return
    const { work, action } = row
    if (action?.pages) return turn(action.label)
    if (action?.done) return void Promise.resolve(action.run()).then(() => say(row.key), close)
    if (work && apart) window.open(address(work), '_blank', 'noopener')
    // Closed first, so the keyboard is back where it was before anything opens from there.
    flushSync(close)
    if (action) void action.run()
    else if (!apart) { leave?.(); go(address(work!)) }
  }

  function press(event: KeyboardEvent) {
    // Nothing typed here is for the work or the list behind.
    event.stopPropagation()
    // While a Chinese word is being chosen, these keys belong to the keyboard.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return event.key === 'Escape' ? event.preventDefault() : undefined
    // A button that has the keyboard does its own work.
    if (event.key === 'Enter' && event.target !== field.current) return
    if (event.key === 'Backspace' && page && !query) { event.preventDefault(); return back() }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step && !['Enter', 'Escape', 'Tab'].includes(event.key) && !((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) return
    event.preventDefault()
    if (step) pick(rows[(at + step + rows.length) % rows.length]?.key)
    else if (event.key === 'Enter') run(rows[at], event.metaKey || event.ctrlKey)
    else if (event.key === 'Escape' && query) { type(''); pick(undefined) }
    else if (event.key === 'Escape' && page) back()
    else if (event.key !== 'Tab') close()
  }

  let n = 0
  const option = (row: Row) => {
    const here = n++, Icon = did === row.key ? Check : row.icon
    const props = { id: id + here, role: 'option', 'aria-selected': here === at, className: 'if-option',
      // A pointer that rests while the list scrolls under it takes nothing from the keyboard.
      onPointerMove: () => { if (here !== at) pick(row.key) } }
    const inside = <><Icon size={17} strokeWidth={1.75} aria-hidden="true" />
      <span>{did === row.key ? row.action!.done : <Marked text={row.label} hits={row.hits} />}{row.excerpt && <Excerpt text={row.excerpt} word={word} />}</span>
      {row.action?.pages && <ChevronRight size={15} aria-hidden="true" />}</>
    if (!row.work) return <div key={row.key} {...props} onClick={() => run(row)}>{inside}</div>
    // A link, so that a press with ⌘ or the middle button opens another tab.
    return <a key={row.key} {...props} href={address(row.work)} tabIndex={-1} onClick={(event: Press) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return
      event.preventDefault()
      run(row)
    }}>{inside}</a>
  }

  return <div className="if-ui">
    <dialog ref={box} className="if-sheet if-palette" data-center aria-label="搜索" onKeyDown={press}
      onCancel={event => { event.preventDefault(); close() }} onPointerDown={event => {
        if (event.target !== event.currentTarget) return
        // Or the press would take the keyboard from where closing puts it.
        event.preventDefault()
        close()
      }}>
      <div className="is-ask">
        {page ? <button type="button" className="is-back" aria-label={'返回，现在是' + title} onPointerDown={event => event.preventDefault()} onClick={back}>
          <ChevronLeft size={15} aria-hidden="true" />{title}</button> : <Search size={18} strokeWidth={1.75} aria-hidden="true" />}
        <input ref={field} type="text" role="combobox" aria-label={title ?? '搜索作品或操作'} aria-autocomplete="list" aria-expanded="true" aria-controls={id + 'list'}
          aria-activedescendant={rows.length ? id + at : undefined} placeholder={page ? '' : '搜索作品或操作'} maxLength={100} autoComplete="off" spellCheck={false} enterKeyHint="go"
          value={query} onChange={event => { type(event.target.value); pick(undefined) }} />
        {/* A phone has no Esc, and the panel leaves nothing beside it to press. */}
        <button type="button" className="is-cancel" onClick={close}>取消</button>
      </div>
      {/* The field keeps the keyboard while the list is pressed. */}
      <div ref={list} id={id + 'list'} className="is-answers" role="listbox" aria-label="结果" onPointerDown={event => event.preventDefault()}>
        {sections.map((section, i) => section.name
          ? <div key={section.name} role="group" aria-labelledby={id + 'group' + i}><div className="is-group" id={id + 'group' + i} role="presentation">{section.name}</div>{section.rows.map(option)}</div>
          : section.rows.map(option))}
      </div>
      {word && !rows.length && <p role="status">{page || found?.word === word ? '没有找到「' + word + '」。' : '正在搜索…'}</p>}
    </dialog>
  </div>
}
