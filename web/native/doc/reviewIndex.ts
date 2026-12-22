import type { Node } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { isReviewType, readReviewBlock, type Cell, type Column, type Gallery, type Records } from '../../../src/review.ts'
import { blockOf } from './decide/convert.ts'

/** What the editor's review blocks look up in the document and in their own data. */
const galleries = new WeakMap<Node, Gallery[]>()
// ProseMirror keeps unchanged nodes, so after a keystroke only the path to it is read again.
function galleriesIn(node: Node): Gallery[] {
  let found = galleries.get(node)
  if (found) return found
  found = []
  if (node.type.name === 'compare') found.push(blockOf<Gallery>(node))
  else if (node.type.name === 'gallery') {
    try { found.push(readReviewBlock({ type: 'gallery', ...JSON.parse(node.attrs.data) }) as Gallery) } catch { /* The block itself says it cannot be read. */ }
  } else if (!node.isTextblock) node.forEach(child => found!.push(...galleriesIn(child)))
  galleries.set(node, found)
  return found
}
/** The approved design may be a choice made earlier in the same document. */
export const findGallery = (doc: Node, id?: string) => id ? galleriesIn(doc).find(gallery => gallery.id === id) : undefined
export const listGalleries = (doc: Node) => galleriesIn(doc)

/** A poll, a comparison and a check written on the page carry their id as an attribute. */
const written = (node: Node) => node.type.name === 'poll' || node.type.name === 'compare' || node.type.name === 'verify'
function dataOf(node: Node): { id: string } | undefined {
  if (written(node)) return { id: String(node.attrs.id ?? '') }
  if (!isReviewType(node.type.name)) return
  try {
    const data = JSON.parse(node.attrs.data)
    if (typeof data.id === 'string') return data
  } catch { /* Nothing to rename. */ }
}

/** A copied or pasted block gets its own id, so decisions stay with the block they were made on. */
export function renameCopies(transactions: readonly Transaction[], before: EditorState, after: EditorState) {
  // What arrives from others keeps its ids. Their page already named their copies.
  if (!transactions.some(tr => tr.docChanged) || transactions.some(tr => tr.getMeta(ySyncPluginKey)?.isChangeOrigin)) return
  const originals = new Set<number>()
  before.doc.descendants((node, pos) => {
    if (!dataOf(node)) return
    for (const tr of transactions) {
      const next = tr.mapping.mapResult(pos, 1)
      if (next.deleted) return
      pos = next.pos
    }
    originals.add(pos)
  })
  const taken = new Set<string>(), added: [number, { id: string }][] = []
  after.doc.descendants((node, pos) => {
    const data = dataOf(node)
    if (!data) return
    if (originals.has(pos)) taken.add(data.id)
    else added.push([pos, data])
  })
  const change = after.tr
  for (const [pos, data] of added) {
    if (data.id && !taken.has(data.id)) { taken.add(data.id); continue }
    const node = after.doc.nodeAt(pos)!
    const id = (data.id || node.type.name).slice(0, 33) + '-' + Math.random().toString(36).slice(2, 8)
    taken.add(id)
    if (written(node)) change.setNodeAttribute(pos, 'id', id)
    else change.setNodeMarkup(pos, undefined, { data: JSON.stringify({ ...data, id }) })
  }
  return change.docChanged ? change : undefined
}

const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 })
export const show = (column: Column, value: Cell | undefined) => value === undefined || value === null ? ''
  : column.type === 'check' ? value ? '是' : '否' : column.type === 'number' ? numbers.format(Number(value)) : String(value)

type Row = Records['rows'][number]
/** What each row reads as. Built once per change of data, so typing in the search box only compares text. */
export function tableText(columns: Column[], rows: Row[], cell: (row: Row, column: Column) => Cell | undefined) {
  return new Map(rows.map(row => [row, columns.map(column => show(column, cell(row, column))).join('\n').toLowerCase()]))
}
export function matching(rows: Row[], text: Map<Row, string>, query: string) {
  const word = query.trim().toLowerCase()
  return word ? rows.filter(row => text.get(row)!.includes(word)) : [...rows]
}
