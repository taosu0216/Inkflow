import { Extension } from '@tiptap/core'
import { isChangeOrigin } from '@tiptap/extension-collaboration'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

// Folding is a reading preference of this window. Peers and readers always see the whole text.
type Folds = { headings: Set<number>; decorations: DecorationSet }
const key = new PluginKey<Folds>('folding')

/** Hides everything between a folded heading and the next one of the same or a higher level. */
export function foldedRanges(doc: Node, headings: Set<number>) {
  const ranges: { heading: number; from: number; to: number }[] = []
  let level = 0
  doc.forEach((node, pos) => {
    const own = node.type.name === 'heading' ? Number(node.attrs.level) : 0
    if (own && level && own <= level) level = 0
    if (level) ranges[ranges.length - 1].to = pos + node.nodeSize
    else if (own && headings.has(pos)) {
      level = own
      ranges.push({ heading: pos, from: pos + node.nodeSize, to: pos + node.nodeSize })
    }
  })
  return ranges
}

function decorate(doc: Node, headings: Set<number>): Folds {
  if (!headings.size) return { headings, decorations: DecorationSet.empty }
  const marks: Decoration[] = []
  const ranges = foldedRanges(doc, headings)
  doc.forEach((node, pos) => {
    const end = pos + node.nodeSize
    if (ranges.some(range => range.heading === pos)) marks.push(Decoration.node(pos, end, { class: 'has-fold' }))
    else if (ranges.some(range => pos >= range.from && end <= range.to)) marks.push(Decoration.node(pos, end, { class: 'is-folded' }))
  })
  return { headings, decorations: DecorationSet.create(doc, marks) }
}

export const isFolded = (state: EditorState, pos: number) => !!key.getState(state)?.headings.has(pos)
export const toggleFold = (view: EditorView, pos: number) => view.dispatch(view.state.tr.setMeta(key, pos).setMeta('addToHistory', false))
export function unfoldAll(view: EditorView) {
  const folded = [...key.getState(view.state)?.headings ?? []]
  folded.forEach(pos => toggleFold(view, pos))
  return folded.length > 0
}

export const Folding = Extension.create({
  name: 'folding',
  addProseMirrorPlugins: () => [new Plugin<Folds>({
    key,
    state: {
      init: (_, state) => decorate(state.doc, new Set()),
      apply(tr, old, before, state) {
        const toggled = tr.getMeta(key) as number | undefined
        if (toggled === undefined && (!old.headings.size || (!tr.docChanged && !tr.selectionSet))) return old
        const headings = new Set<number>()
        const { doc, selection } = state
        if (tr.docChanged && isChangeOrigin(tr)) {
          // A peer's update can replace the whole body in one step. Follow the heading text instead of its position.
          const names = new Set<string>()
          old.headings.forEach(pos => { const node = before.doc.nodeAt(pos); if (node) names.add(node.attrs.level + node.textContent) })
          doc.forEach((node, pos) => { if (node.type.name === 'heading' && names.has(node.attrs.level + node.textContent)) headings.add(pos) })
        } else old.headings.forEach(pos => {
          const next = tr.mapping.map(pos)
          if (doc.nodeAt(next)?.type.name === 'heading') headings.add(next)
        })
        if (toggled !== undefined) {
          if (!headings.delete(toggled)) headings.add(toggled)
        } else foldedRanges(doc, headings).forEach(({ heading, from, to }) => {
          // Typing must stay visible, so open the section that now holds the caret.
          if (selection.from > from && selection.from < to) headings.delete(heading)
        })
        return decorate(doc, headings)
      },
    },
    props: { decorations: state => key.getState(state)?.decorations },
  })],
})
