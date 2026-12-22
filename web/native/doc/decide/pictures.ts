import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap'
import { action } from '../action'
import { fresh } from './edit'

/** Puts one uploaded picture into the block that was in use. False leaves it to stand on its own. */
export type Home = (data: string) => boolean

function find(doc: Node, type: string, id: string) {
  let found: { node: Node; at: number } | undefined
  doc.descendants((node, at) => {
    if (node.type.name === type && node.attrs.id === id) found = { node, at }
    return !found
  })
  return found
}
const childrenOf = (node: Node, at: number) => {
  const found: { node: Node; at: number }[] = []
  node.forEach((child, offset) => found.push({ node: child, at: at + 1 + offset }))
  return found
}
const picture = (node: Node) => childrenOf(node, 0).find(child => child.node.type.name === 'image')

/** An option of a poll takes any number. A card takes one, so more pictures fill the cards after it. */
export function pictureHome(editor: Editor, at?: number): Home | undefined {
  const { doc, selection, schema } = editor.state, $pos = doc.resolve(at ?? selection.from)
  const image = (data: string) => schema.nodes.image.create({ data })
  const commit = (run: () => void) => { action(editor, run); return true }
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth), type = node.type.name, id = String(node.attrs.id)
    if (type === 'pollOption') return data => {
      const option = find(editor.state.doc, type, id)
      return !!option && commit(() => editor.view.dispatch(editor.state.tr.insert(option.at + option.node.nodeSize - 1, image(data))))
    }
    if (type === 'compareOption') return cardHome(editor, String($pos.node(depth - 1).attrs.id), id, image)
    if (type === 'verify') return shotHome(editor, id, image)
    if (type === 'tableCell' || type === 'tableHeader') return cellHome(editor, $pos.end(depth), image)
  }
}

/** A table cell has no name, so its end is followed while others type. */
function cellHome(editor: Editor, end: number, image: (data: string) => Node): Home {
  const binding = () => ySyncPluginKey.getState(editor.state)!.binding
  const place = absolutePositionToRelativePosition(end, binding().type, binding().mapping)
  return data => {
    const { doc: shared, type, mapping } = binding()
    const at = relativePositionToAbsolutePosition(shared, type, place, mapping)
    if (at === null) return false
    const $end = editor.state.doc.resolve(at)
    // The picture takes the place of the empty line an empty cell starts with.
    const empty = $end.parent.childCount === 1 && $end.nodeBefore?.type.name === 'paragraph' && !$end.nodeBefore.content.size
    action(editor, () => editor.view.dispatch(editor.state.tr.replaceWith(empty ? at - 2 : at, at, image(data))))
    return true
  }
}

function cardHome(editor: Editor, block: string, first: string, image: (data: string) => Node): Home {
  let filled: string | undefined
  return data => {
    const found = find(editor.state.doc, 'compare', block)
    if (!found) return false
    const cards = childrenOf(found.node, found.at).slice(1), free = (card: { node: Node }) => !picture(card.node) && card.node.attrs.html === null
    const after = cards.findIndex(card => card.node.attrs.id === (filled ?? first))
    if (after < 0) return false
    const card = filled ? cards.slice(after + 1).find(free) : cards[after], tr = editor.state.tr
    if (card) {
      const old = picture(card.node)
      // Under the name, in place of the picture or page that was there.
      if (old) tr.replaceWith(card.at + old.at, card.at + old.at + old.node.nodeSize, image(data))
      else tr.insert(card.at + 1 + card.node.firstChild!.nodeSize, image(data))
      if (card.node.attrs.html !== null) tr.setNodeAttribute(card.at, 'html', null)
      filled = String(card.node.attrs.id)
    } else {
      if (cards.length >= 8) return false
      const { compareOption, compareName, compareBody } = editor.schema.nodes
      filled = fresh()
      tr.insert(found.at + found.node.nodeSize - 1, compareOption.create({ id: filled }, [compareName.create(), image(data), compareBody.create()]))
    }
    action(editor, () => editor.view.dispatch(tr))
    return true
  }
}

/** A picture pasted on a check is what was actually seen. */
function shotHome(editor: Editor, id: string, image: (data: string) => Node): Home {
  let used = false
  return data => {
    const found = !used && find(editor.state.doc, 'verify', id)
    if (!found) return false
    const parts = childrenOf(found.node, found.at), tr = editor.state.tr
    const { $from } = editor.state.selection
    // The picture of the design is replaced only when the caret is in it.
    const inside = $from.depth > 1 && $from.node(-1).type.name === 'verifyShot' && $from.node(-1).attrs.side
    const side = inside === 'before' ? 'before' : 'after'
    const shot = parts.find(part => part.node.type.name === 'verifyShot' && part.node.attrs.side === side)
    if (shot) {
      const old = picture(shot.node)
      if (old) tr.replaceWith(shot.at + old.at, shot.at + old.at + old.node.nodeSize, image(data))
      else tr.insert(shot.at + 1, image(data))
      tr.setNodeAttribute(shot.at, 'html', null)
    } else {
      const evidence = parts.find(part => part.node.type.name === 'verifyEvidence')
      tr.insert(evidence?.at ?? found.at + found.node.nodeSize - 1, editor.schema.nodes.verifyShot.create({ side }, image(data)))
    }
    used = true
    action(editor, () => editor.view.dispatch(tr.setSelection(TextSelection.near(tr.selection.$from))))
    return true
  }
}
