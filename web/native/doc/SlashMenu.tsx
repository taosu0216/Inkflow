import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Extension, type Editor, type Range } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion, { exitSuggestion, type SuggestionProps } from '@tiptap/suggestion'
import { action, placeMenu } from './action'
import { findCommands, type BlockCommand, type Insert } from './commands'

type Session = { items: BlockCommand[]; range: Range; query: string; rect: DOMRect | null; key: PluginKey }
export type SlashBridge = {
  show: (session?: Session) => void
  press: (event: KeyboardEvent) => boolean
}

export const slashCommands = (bridge: RefObject<SlashBridge | null>) => Extension.create({
  name: 'slashCommands',
  addProseMirrorPlugins() {
    // Chinese keyboards produce 、 on the same key as the slash.
    return ['/', '、'].map(char => {
      const pluginKey = new PluginKey('slash' + char)
      const show = ({ items, range, query, clientRect }: SuggestionProps<BlockCommand>) =>
        bridge.current?.show({ items, range, query, rect: clientRect?.() ?? null, key: pluginKey })
      return Suggestion<BlockCommand>({
        editor: this.editor,
        char,
        pluginKey,
        startOfLine: char === '、',
        // A peer can type a slash as well. Only the person at this keyboard opens a menu.
        shouldShow: ({ editor }) => editor.isFocused && editor.isEditable,
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }) => findCommands(query),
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

export function SlashMenu({ editor, bridge, open }: {
  editor: Editor
  bridge: RefObject<SlashBridge | null>
  open: (name: Insert) => void
}) {
  const [session, show] = useState<Session>()
  const [index, move] = useState(0)
  const [place, setPlace] = useState<{ left: number; top: number }>()
  const menu = useRef<HTMLDivElement>(null)
  const count = session?.items.length ?? 0
  const current = Math.min(index, Math.max(0, count - 1))
  useEffect(() => move(0), [session?.query])

  function run(item?: BlockCommand) {
    if (!session || !item) return false
    const { range } = session
    action(editor, () => {
      const chain = editor.chain().focus().deleteRange(range)
      if (item.run) item.run(chain).run()
      else chain.run()
    })
    show(undefined)
    if (item.open) open(item.open)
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
      return (event.key === 'Enter' || event.key === 'Tab') && !event.isComposing && run(session.items[current])
    },
  }

  useLayoutEffect(() => {
    const node = menu.current, frame = node?.closest('.ink-native')?.getBoundingClientRect()
    if (!session?.rect || !node || !frame) return
    setPlace(placeMenu(session.rect, frame, { width: node.offsetWidth, height: node.offsetHeight }))
  }, [session])
  useLayoutEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current, session])

  if (!session || !count) return null
  return <div ref={menu} className="ink-menu ink-slash" role="listbox" aria-label="插入内容"
    style={place ?? { visibility: 'hidden' }} onMouseDown={event => event.preventDefault()}>
    {session.items.map((item, i) => <div key={item.id}>
      {!session.query && item.group !== session.items[i - 1]?.group && <small>{item.group}</small>}
      <div role="option" aria-selected={i === current} className="ink-item" onPointerMove={() => move(i)} onClick={() => run(item)}>
        <item.icon size={17} strokeWidth={1.75} /><span>{item.title}</span><em>{item.hint}</em>
      </div>
    </div>)}
  </div>
}
