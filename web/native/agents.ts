import * as Y from 'yjs'
import type { Awareness } from 'y-protocols/awareness'
import type { Point } from './geometry'

/** An agent works through requests and holds no socket. It still gets a seat in the shared presence, so people see who changed what. */
export type Visit = { name: string; doing: 'read' | 'edit' | 'comment' }

const known: [RegExp, string][] = [
  [/claude/i, '#c9552f'], [/codex|openai|chatgpt/i, '#0c8a66'], [/cursor/i, '#5f6771'], [/gemini|google/i, '#0f7fc4'], [/copilot|github/i, '#14171c'],
]
const others = ['#a86a12', '#0b7f7f', '#9a3f6c', '#b8362a']
function seat(name: string) {
  let hash = 7
  for (const letter of name) hash = (hash * 31 + letter.codePointAt(0)!) >>> 0
  // Editors pick random 32-bit numbers. This range keeps one stable seat per name beside them.
  return { id: 0xa9e00000 + hash % 0xfffff, color: known.find(([test]) => test.test(name))?.[1] ?? others[hash % others.length] }
}

type Place = { cursor?: { anchor: Y.RelativePosition; head: Y.RelativePosition }; selection?: string[]; stops?: Point[] }

/** What the last incoming update touched: the blocks of a document, or the shapes of a board. */
function touched(doc: Y.Doc, change: Y.Transaction): Place | undefined {
  const text = doc.getXmlFragment('default'), shapes = doc.getMap<Y.Map<unknown>>('shapes')
  const fresh = (type: Y.AbstractType<any>) => (type._item?.id.clock ?? 0) >= (change.beforeState.get(type._item?.id.client ?? -1) ?? 0)
  const ids = new Set<string>(), blocks = new Set<unknown>()
  for (const [type, keys] of change.changed) {
    if (type === shapes as unknown) keys.forEach(key => key !== null && shapes.has(key) && ids.add(key))
    else if (type === text as unknown) text.toArray().forEach(node => fresh(node) && blocks.add(node))
    else {
      let node: Y.AbstractType<any> | null = type
      while (node?.parent && node.parent !== text as unknown && node.parent !== shapes as unknown) node = node.parent as Y.AbstractType<any>
      if (node?.parent === shapes as unknown) ids.add(node!._item!.parentSub!)
      else if (node?.parent === text as unknown) blocks.add(node)
    }
  }
  if (ids.size) {
    // A connector follows its shapes and has no position of its own.
    const placed = [...ids].flatMap(id => {
      const shape = shapes.get(id), [x, y, w, h] = ['x', 'y', 'w', 'h'].map(key => Number(shape?.get(key)))
      return Number.isFinite(x + y + w + h) && !shape!.get('from') ? [{ id, x, y, w, h }] : []
    }).sort((a, b) => a.x - b.x || a.y - b.y).slice(0, 12)
    if (!placed.length) return
    return { selection: placed.map(shape => shape.id), stops: placed.map(({ x, y, w, h }) => ({ x: x + w * .82, y: y + h * .78 })) }
  }
  const order = text.toArray(), changed = order.flatMap((node, index) => blocks.has(node) ? [index] : [])
  if (!changed.length) return
  return { cursor: { anchor: Y.createRelativePositionFromTypeIndex(text, changed[0]), head: end(text, order[changed.at(-1)!], changed.at(-1)!) } }
}

/** The caret sits after the last word of a block. A block without words is marked from outside. */
function end(root: Y.XmlFragment, node: unknown, index: number): Y.RelativePosition {
  let last = node
  while (last instanceof Y.XmlElement && last.length) last = last.get(last.length - 1)
  return last instanceof Y.XmlText ? Y.createRelativePositionFromTypeIndex(last, last.length) : Y.createRelativePositionFromTypeIndex(root, index + 1)
}

/** Seats leave by themselves: presence without news for 30 seconds expires. */
export function agentSeats(doc: Y.Doc, awareness: Awareness, incoming: unknown) {
  let place: Place | undefined
  const walks = new Map<number, ReturnType<typeof setInterval>>()
  const watch = (change: Y.Transaction) => { if (change.origin === incoming) place = touched(doc, change) }
  doc.on('afterTransaction', watch)
  return {
    visit({ name, doing }: Visit) {
      const { id, color } = seat(name), { stops, ...rest } = doing === 'edit' && place || {} as Place
      const sit = (state: object) => {
        const before = awareness.getStates().get(id)
        awareness.meta.set(id, { clock: (awareness.meta.get(id)?.clock ?? 0) + 1, lastUpdated: Date.now() })
        awareness.states.set(id, { ...before, ...state })
        const news = [{ added: before ? [] : [id], updated: before ? [id] : [], removed: [] }, 'agent']
        awareness.emit('change', news)
        awareness.emit('update', news)
      }
      sit({ ...rest, ...(stops && { pointer: stops[0] }), user: { id, name, color, agent: true, doing } })
      if (doing === 'edit') place = undefined
      if (!stops) return
      // The pointer walks from shape to shape, so people can follow what changed.
      clearInterval(walks.get(id))
      let step = 0
      const walk = setInterval(() => { if (++step < stops.length) sit({ pointer: stops[step] }); else clearInterval(walk) }, 420)
      walks.set(id, walk)
    },
    leave() {
      doc.off('afterTransaction', watch)
      walks.forEach(clearInterval)
    },
  }
}
