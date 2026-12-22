import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Extension, type ChainedCommands, type Editor, type Range } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion, { exitSuggestion, type SuggestionProps } from '@tiptap/suggestion'
import { action, fitMenu } from './action'
import { dayCommands, findCommands, type BlockCommand, type Insert } from './commands'
import { findPeople, usePeople, useWorks } from './people'
import { tint } from '../mark'
import { Plug } from 'lucide-react'
import { useConnections } from './live/connections'
import { kindIcons } from '../../shell/kinds'
import type { Workspace } from '../toolbar'

type Session = { char: string; range: Range; query: string; rect: DOMRect | null; key: PluginKey; atEdge: boolean }
export type SlashBridge = {
  show: (session?: Session) => void
  press: (event: KeyboardEvent) => boolean
}

/** One menu for both keys: / puts something in, @ names someone, a work or a day. */
export const slashCommands = (bridge: RefObject<SlashBridge | null>) => Extension.create({
  name: 'slashCommands',
  addProseMirrorPlugins() {
    // Chinese keyboards produce 、 on the same key as the slash.
    return ['/', '、', '@'].map(char => {
      const pluginKey = new PluginKey('slash' + char)
      const show = ({ range, query, clientRect }: SuggestionProps<never>) =>
        bridge.current?.show({ char, range, query, rect: clientRect?.() ?? null, key: pluginKey, atEdge: startsAfresh(this.editor, range.from) })
      return Suggestion<never>({
        editor: this.editor,
        char,
        pluginKey,
        startOfLine: char === '、',
        // Chinese has no spaces between words, so both keys may follow any of them.
        allowedPrefixes: null,
        // A peer can type a slash as well. Only the person at this keyboard opens a menu.
        shouldShow: ({ editor }) => editor.isFocused && editor.isEditable,
        allow: ({ state, range }) => {
          const at = state.doc.resolve(range.from)
          // After a Latin letter these are part of an address or a path, not a request.
          return !at.parent.type.spec.code && !(char === '@' ? /[\w.+-]$/ : /[\w.:/<-]$/).test(at.parent.textBetween(0, at.parentOffset, undefined, '\ufffc'))
        },
        items: () => [],
        render: () => ({
          onStart: show,
          onUpdate: show,
          onKeyDown: ({ event }) => bridge.current?.press(event) ?? false,
          onExit: () => bridge.current?.show(undefined),
        }),
      })
    })
  },
})

/** Whether the key opens a line or follows a space. Only then is an empty answer worth showing. */
function startsAfresh(editor: Editor, from: number) {
  const at = editor.state.doc.resolve(from)
  return /(^|\s)$/.test(at.parent.textBetween(0, at.parentOffset, undefined, '\ufffc'))
}

// The list's own padding.
const edge = 5
const rowsOf = (list: HTMLElement) => [...list.children] as HTMLElement[]
/** A scrolled list starts with a whole row, at the end of it too. */
function wholeRows(list: HTMLElement) {
  const over = list.scrollHeight - list.clientHeight
  if (over <= 0) return
  const top = rowsOf(list).find(row => row.offsetTop - edge >= over)
  if (top) list.style.maxHeight = list.scrollHeight - top.offsetTop + edge + 'px'
}

type Entry = { id: string; title: string; hint: string; group: string; mark?: string; strip?: boolean; sign: ReactNode; run?: (chain: ChainedCommands) => ChainedCommands; open?: Insert; preset?: string }
const entry = ({ icon: Icon, ...item }: BlockCommand): Entry => ({ ...item, sign: <Icon size={16} strokeWidth={1.75} /> })
export function SlashMenu({ editor, bridge, open, workspace }: {
  editor: Editor
  bridge: RefObject<SlashBridge | null>
  open: (name: Insert, preset?: string) => void
  workspace: Workspace
}) {
  const [session, show] = useState<Session>()
  const [index, move] = useState(0)
  const [place, setPlace] = useState<{ left: number; top: number }>()
  const pointer = useRef('')
  const menu = useRef<HTMLDivElement>(null), name = useId()
  const naming = session?.char === '@', query = session?.query ?? ''
  const operations = useConnections(session && !naming ? workspace.room : undefined)
  const connectors = useMemo(() => operations.map(({ id, name, title, description, service, account }): BlockCommand => ({
    id: 'live-' + id, title: title ?? name, hint: description || '从 ' + service + ' 取数据', icon: Plug, keys: 'live ' + name + ' ' + service + ' ' + description, group: '数据', open: 'live', preset: id,
    // A connected service brings dozens. They answer a search and stay out of the resting list.
    rare: !!account,
  })), [operations])
  const people = usePeople(workspace.room, workspace.awareness, naming)
  const works = useWorks(naming ? query : undefined, workspace.room?.id)
  const items = useMemo((): Entry[] => !session ? [] : !naming ? findCommands(query, connectors).map(entry) : [
    ...findPeople(query, people).map((person): Entry => ({ id: person.group + person.name + person.id, title: person.name, hint: person.hint, group: person.group,
      sign: person.logo ? <img src={person.logo} alt="" /> : <b style={{ color: tint(person.name) }}>{Array.from(person.name)[0]}</b>,
      run: chain => chain.insertContent([{ type: 'mention', attrs: { name: person.name, id: person.id ?? null } }, { type: 'text', text: ' ' }]) })),
    ...works.map(({ id, title, kind }): Entry => { const Icon = kindIcons[kind]; return { id: 'work' + id, title, hint: '插入这件作品的链接', group: '作品', sign: <Icon size={16} strokeWidth={1.75} />,
      run: chain => chain.insertContent([{ type: 'work', attrs: { id, title, kind } }, { type: 'text', text: ' ' }]) } }),
    ...(query ? dayCommands(query) : ['今天', '明天'].flatMap(dayCommands)).map(entry),
  // People arrive after the menu opens. Their list is new on every render, so its length and names stand in for it.
  ], [session, naming, query, connectors, works, people.map(person => person.name).join('\n')])
  const count = items.length, current = Math.min(index, Math.max(0, count - 1)), chosen = items[current]
  // A few letters that match nothing get an answer. A long run of them is ordinary writing.
  const nothing = !count && !!session?.atEdge && query.length > 0 && query.length <= 8
  useEffect(() => move(0), [query])
  // The writing styles share one row, until something is typed.
  const strip = naming || query ? 0 : items.filter(item => item.strip).length

  function run(item?: Entry) {
    if (!session || !item) return false
    const { range } = session
    show(undefined)
    action(editor, () => {
      const chain = editor.chain().focus().deleteRange(range)
      if (item.run) item.run(chain).run()
      else chain.run()
    })
    if (item.open) open(item.open, item.preset)
    return true
  }

  bridge.current = {
    show,
    press(event) {
      if (!session) return false
      if (event.key === 'Escape') {
        exitSuggestion(editor.view, session.key)
        return true
      }
      if (!count) return false
      const next = event.key === 'ArrowDown' ? current < strip ? strip % count : (current + 1) % count
        : event.key === 'ArrowUp' ? current < strip ? count - 1 : current === strip && strip ? 0 : (current + count - 1) % count
        : current < strip && event.key === 'ArrowRight' ? (current + 1) % strip
        : current < strip && event.key === 'ArrowLeft' ? (current + strip - 1) % strip : undefined
      if (next !== undefined) {
        move(next)
        return true
      }
      return (event.key === 'Enter' || event.key === 'Tab') && !event.isComposing && run(chosen)
    },
  }

  // The caret stays in the text, so the text field says which option is highlighted.
  useEffect(() => {
    const field = editor.view.dom
    if (!chosen) return
    field.setAttribute('aria-controls', name + 'list')
    field.setAttribute('aria-activedescendant', name + current)
    return () => { field.removeAttribute('aria-controls'); field.removeAttribute('aria-activedescendant') }
  }, [editor, chosen?.id, current, name])
  useLayoutEffect(() => {
    const node = menu.current, frame = node?.closest('.ink-native')?.getBoundingClientRect()
    if (!session?.rect || !node || !frame) return
    const list = node.querySelector<HTMLElement>('[role="listbox"]')
    const size = () => ({ width: node.offsetWidth, height: node.offsetHeight })
    const ceiling = node.closest('.ink-native')!.querySelector('.ink-page')?.getBoundingClientRect().top
    const fit = () => fitMenu(session.rect!, frame, size(), ceiling)
    if (list) {
      list.style.maxHeight = ''
      // Where neither side of the line has room for the whole list, the list gives way, never the line being typed.
      const { height } = fit()
      if (height !== undefined) list.style.maxHeight = Math.max(96, height - (node.offsetHeight - list.offsetHeight)) + 'px'
      wholeRows(list)
    }
    setPlace(fit())
  }, [session, count, nothing])
  useLayoutEffect(() => {
    const list = menu.current?.querySelector<HTMLElement>('[role="listbox"]')
    const row = list?.querySelector<HTMLElement>('[aria-selected="true"]')?.parentElement
    if (!list || !row) return
    if (current <= strip) list.scrollTop = 0
    else if (row.offsetTop - edge < list.scrollTop) list.scrollTop = row.offsetTop - edge
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      const top = rowsOf(list).find(other => other.offsetTop + list.clientHeight >= row.offsetTop + row.offsetHeight)
      list.scrollTop = (top ?? row).offsetTop - edge
    }
  }, [current, session])

  if (!session || !count && !nothing) return null
  const style = place ?? { visibility: 'hidden' as const }
  if (nothing) return <div ref={menu} className="ink-menu ink-slash" style={style} role="status"><p>没有匹配的内容</p></div>
  // A menu that opens under a resting pointer keeps the first choice. Only a pointer that moves chooses.
  const point = (index: number) => (event: React.PointerEvent) => {
    const at = event.clientX + ',' + event.clientY
    if (pointer.current && pointer.current !== at) move(index)
    pointer.current = at
  }
  const option = (item: Entry, i: number) => ({ role: 'option', id: name + i, 'aria-selected': i === current, onPointerMove: point(i), onClick: () => run(item) })
  return <div ref={menu} className="ink-menu ink-slash" style={style} onMouseDown={event => event.preventDefault()}>
    <div role="listbox" id={name + 'list'} aria-label={naming ? '提到' : '插入内容'} aria-describedby={name}>
      {strip > 0 && <div role="group" aria-label="基础" className="ink-strip">
        {items.slice(0, strip).map((item, i) => <div key={item.id} {...option(item, i)} aria-label={item.title} title={item.title}>{item.sign}</div>)}
      </div>}
      {items.slice(strip).map((item, after) => { const i = strip + after; return <div key={item.id}>
        {(naming || !query) && item.group !== items[i - 1]?.group && <small>{item.group}</small>}
        <div {...option(item, i)} className="ink-item">
          <i>{item.sign}</i><span>{item.title}</span>{item.mark && <kbd>{item.mark}</kbd>}
        </div>
      </div> })}
    </div>
    <p id={name}>{current < strip ? <>{chosen.title}<kbd>{chosen.mark}</kbd></> : chosen?.hint}</p>
  </div>
}
