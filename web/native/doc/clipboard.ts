import { Extension } from '@tiptap/core'
import { DOMParser, DOMSerializer, Fragment, type Node, type Schema } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { reviewTypes } from '../../../src/review'
import type { Workspace } from '../toolbar'
import { send } from './files/upload'

// These blocks keep their content in attributes that a rich-text copy leaves out. The content waits
// here, and the clipboard carries only a number for it: nothing private travels, and no other site can forge it.
const kept = ['embed', ...reviewTypes]
type Held = { ref: string; attrs: Record<string, unknown>; content?: unknown[]; from?: string }
const store = 'inkflow.clip'
let memory: Held[] = []

function held(): Held[] {
  try { return JSON.parse(localStorage.getItem(store) ?? '[]') } catch { return memory }
}
function hold(entry: Omit<Held, 'ref'>) {
  const list = held(), same = JSON.stringify([entry.attrs, entry.content, entry.from])
  const found = list.find(item => JSON.stringify([item.attrs, item.content, item.from]) === same)
  if (found) return found.ref
  const ref = crypto.randomUUID()
  memory = [{ ref, ...entry }, ...list].slice(0, 40)
  while (memory.length > 1 && JSON.stringify(memory).length > 1_500_000) memory.pop()
  try { localStorage.setItem(store, JSON.stringify(memory)) } catch { /* The same tab still has it. */ }
  return ref
}
const find = (ref: string | null) => [...held(), ...memory].find(item => item.ref === ref)

function serializer(schema: Schema, from?: string) {
  const base = DOMSerializer.fromSchema(schema)
  const nodes = { ...base.nodes }
  for (const name of kept) nodes[name] = (node: Node) => ['div', { 'data-type': name, 'data-ink': hold({ attrs: node.attrs, content: node.content.toJSON() ?? undefined, from }) }, name === 'embed' ? '交互内容' : '评审内容']
  return new DOMSerializer(nodes, base.marks)
}
function parser(schema: Schema) {
  return new DOMParser(schema, [...kept.map(name => ({ tag: `div[data-type="${name}"][data-ink]`, node: name,
    getAttrs: (element: HTMLElement) => find(element.dataset.ink ?? null)?.attrs ?? false,
    getContent: (element: globalThis.Node) => Fragment.fromJSON(schema, find((element as HTMLElement).dataset.ink ?? null)?.content ?? []) })), ...DOMParser.fromSchema(schema).rules])
}

/** Files of another work that this one does not list yet. */
async function bring(room: NonNullable<Workspace['room']>, entries: Held[]) {
  for (const { from, attrs } of entries) {
    if (!from || from === room.id) continue
    for (const [, name, type] of JSON.stringify(attrs).matchAll(/asset:([0-9a-f]{64})\.(\w+)/g)) {
      const file = await fetch('/api/rooms/' + encodeURIComponent(from) + '/assets/' + name + '-' + type)
      // Uploading the same bytes again only lists them here.
      if (file.ok) await send(room, new File([await file.blob()], name + '.' + type), () => {})
    }
  }
}

/** Copy, cut, drag and paste keep whole blocks, within a work and from one work to another in this browser. */
export const Clipboard = Extension.create<{ room?: Workspace['room'] }>({
  name: 'blockClipboard',
  addProseMirrorPlugins() {
    const { room } = this.options, { schema } = this.editor
    return [new Plugin({
      props: {
        clipboardSerializer: serializer(schema, room?.id),
        clipboardParser: parser(schema),
        handlePaste(view, event) {
          const html = event.clipboardData?.getData('text/html')
          if (!room || !html?.includes('data-ink')) return false
          const entries = [...html.matchAll(/data-ink="([\w-]+)"/g)].flatMap(([, ref]) => find(ref) ?? [])
          if (!entries.some(({ from, attrs }) => from && from !== room.id && JSON.stringify(attrs).includes('asset:'))) return false
          // The files must be here before the blocks that show them.
          void bring(room, entries).catch(() => {}).then(() => { if (!view.isDestroyed) view.pasteHTML(html) })
          return true
        },
      },
    })]
  },
})
