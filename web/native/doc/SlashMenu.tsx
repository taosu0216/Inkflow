import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Extension, type ChainedCommands, type Editor, type Range } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion, { exitSuggestion, type SuggestionProps } from '@tiptap/suggestion'
import { action, placeMenu } from './action'
import { dayCommands, findCommands, type BlockCommand, type Insert } from './commands'
import { findPeople, usePeople } from './people'
import type { Workspace } from '../toolbar'

type Session = { char: string; range: Range; query: string; rect: DOMRect | null; key: PluginKey }
export type SlashBridge = {
  show: (session?: Session) => void
  press: (event: KeyboardEvent) => boolean
}

/** One menu for both keys: / puts something in, @ names someone or a day. */
export const slashCommands = (bridge: RefObject<SlashBridge | null>) => Extension.create({
  name: 'slashCommands',
  addProseMirrorPlugins() {
    // Chinese keyboards produce 、 on the same key as the slash.
    return ['/', '、', '@'].map(char => {
      const pluginKey = new PluginKey('slash' + char)
      const show = ({ range, query, clientRect }: SuggestionProps<never>) =>
        bridge.current?.show({ char, range, query, rect: clientRect?.() ?? null, key: pluginKey })
      return Suggestion<never>({
        editor: this.editor,
        char,
        pluginKey,
        startOfLine: char === '、',
        // Chinese has no spaces between words, so a name may follow any of them.
        allowedPrefixes: char === '@' ? null : [' '],
        // A peer can type a slash as well. Only the person at this keyboard opens a menu.
        shouldShow: ({ editor }) => editor.isFocused && editor.isEditable,
        allow: ({ state, range }) => {
          const at = state.doc.resolve(range.from)
          return !at.parent.type.spec.code && !(char === '@' && /[\w.+-]$/.test(at.parent.textBetween(0, at.parentOffset, undefined, '\ufffc')))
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

type Entry = { id: string; title: string; hint: string; group: string; mark?: string; sign: ReactNode; run?: (chain: ChainedCommands) => ChainedCommands; open?: Insert; preset?: string }
const entry = ({ icon: Icon, ...item }: BlockCommand): Entry => ({ ...item, sign: <Icon size={16} strokeWidth={1.75} /> })
const tints = ['#c23b22', '#2f6db3', '#2c7d59', '#7a55b0', '#b5651d', '#0f7f8a']
const tint = (name: string) => tints[[...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0) % tints.length]

export function SlashMenu({ editor, bridge, open, workspace, connectors }: {
  editor: Editor
  bridge: RefObject<SlashBridge | null>
  open: (name: Insert, preset?: string) => void
  workspace: Workspace
  connectors: BlockCommand[]
}) {
  const [session, show] = useState<Session>()
  const [index, move] = useState(0)
  const [place, setPlace] = useState<{ left: number; top: number }>()
  const menu = useRef<HTMLDivElement>(null), name = useId()
  const naming = session?.char === '@', query = session?.query ?? ''
  const people = usePeople(workspace.room, workspace.awareness, naming)
  const items = useMemo((): Entry[] => !session ? [] : !naming ? findCommands(query, connectors).map(entry) : [
    ...findPeople(query, people).map((person): Entry => ({ id: person.group + person.name + person.id, title: person.name, hint: person.hint, group: person.group,
      sign: person.logo ? <img src={person.logo} alt="" /> : <b style={{ color: tint(person.name) }}>{Array.from(person.name)[0]}</b>,
      run: chain => chain.insertContent([{ type: 'mention', attrs: { name: person.name, id: person.id ?? null } }, { type: 'text', text: ' ' }]) })),
    ...(query ? dayCommands(query) : ['今天', '明天'].flatMap(dayCommands)).map(entry),
  // People arrive after the menu opens. Their list is new on every render, so its length and names stand in for it.
  ], [session, naming, query, connectors, people.map(person => person.name).join('\n')])
  const count = items.length, current = Math.min(index, Math.max(0, count - 1)), chosen = items[current]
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

  useLayoutEffect(() => {
    const node = menu.current, frame = node?.closest('.ink-native')?.getBoundingClientRect()
    if (!session?.rect || !node || !frame) return
    setPlace(placeMenu(session.rect, frame, { width: node.offsetWidth, height: node.offsetHeight }))
  }, [session, count])
  useLayoutEffect(() => {
    const option = menu.current?.querySelector('[aria-selected="true"]')
    // The first item brings its group name along.
    if (current) option?.scrollIntoView({ block: 'nearest' }); else option?.closest('[role="listbox"]')?.scrollTo({ top: 0 })
  }, [current, session])

  if (!session || !count) return null
  return <div ref={menu} className="ink-menu ink-slash" style={place ?? { visibility: 'hidden' }} onMouseDown={event => event.preventDefault()}>
    <div role="listbox" aria-label={naming ? '提到' : '插入内容'} aria-describedby={name}>
      {items.map((item, i) => <div key={item.id}>
        {(naming || !query) && item.group !== items[i - 1]?.group && <small>{item.group}</small>}
        <div role="option" aria-selected={i === current} className="ink-item" onPointerMove={() => move(i)} onClick={() => run(item)}>
          <i>{item.sign}</i><span>{item.title}</span>{item.mark && <kbd>{item.mark}</kbd>}
        </div>
      </div>)}
    </div>
    <p id={name}>{chosen?.hint}</p>
  </div>
}
