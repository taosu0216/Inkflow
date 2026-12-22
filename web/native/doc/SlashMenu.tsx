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

type Entry = { id: string; title: string; hint: string; group: string; mark?: string; sign: ReactNode; run?: (chain: ChainedCommands) => ChainedCommands; open?: Insert; preset?: string }
const entry = ({ icon: Icon, ...item }: BlockCommand): Entry => ({ ...item, sign: <Icon size={16} strokeWidth={1.75} /> })
export function SlashMenu({ editor, bridge, open, workspace }: {
  editor: Editor
  bridge: RefObject<SlashBridge | null>
  open: (name: Insert, preset?: string) => void
  workspace: Workspace
}) {
  const [session, show] = useState<Session>()
  const [index, move] = useState(0)
  const [place, setPlace] = useState<{ left: number; top: number; height?: number }>()
  const menu = useRef<HTMLDivElement>(null), name = useId()
  const naming = session?.char === '@', query = session?.query ?? ''
  const operations = useConnections(session && !naming ? workspace.room : undefined)
  const connectors = useMemo(() => operations.map(({ id, name, description, service }): BlockCommand => ({
    id: 'live-' + id, title: name, hint: description || '从 ' + service + ' 取数据', icon: Plug, keys: 'live ' + service + ' ' + description, group: '数据', open: 'live', preset: id,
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
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        move((current + (event.key === 'ArrowDown' ? 1 : count - 1)) % count)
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
    if (list) list.style.maxHeight = ''
    setPlace(fitMenu(session.rect, frame, { width: node.offsetWidth, height: node.offsetHeight }))
  }, [session, count, nothing])
  useLayoutEffect(() => {
    const option = menu.current?.querySelector('[aria-selected="true"]')
    // The first item brings its group name along.
    if (current) option?.scrollIntoView({ block: 'nearest' }); else option?.closest('[role="listbox"]')?.scrollTo({ top: 0 })
  }, [current, session])

  if (!session || !count && !nothing) return null
  const style = place ? { left: place.left, top: place.top } : { visibility: 'hidden' as const }
  if (nothing) return <div ref={menu} className="ink-menu ink-slash" style={style} role="status"><p>没有匹配的内容</p></div>
  // Where neither side of the line has room for the whole list, the list gives way, never the line being typed.
  const room = place?.height === undefined ? undefined : { maxHeight: Math.max(96, place.height - 44) }
  return <div ref={menu} className="ink-menu ink-slash" style={style} onMouseDown={event => event.preventDefault()}>
    <div role="listbox" id={name + 'list'} style={room} aria-label={naming ? '提到' : '插入内容'} aria-describedby={name}>
      {items.map((item, i) => <div key={item.id}>
        {(naming || !query) && item.group !== items[i - 1]?.group && <small>{item.group}</small>}
        <div role="option" id={name + i} aria-selected={i === current} className="ink-item" onPointerMove={() => move(i)} onClick={() => run(item)}>
          <i>{item.sign}</i><span>{item.title}</span>{item.mark && <kbd>{item.mark}</kbd>}
        </div>
      </div>)}
    </div>
    <p id={name}>{chosen?.hint}</p>
  </div>
}
