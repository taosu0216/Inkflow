import { getSchema, Node, type JSONContent } from '@tiptap/core'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import StarterKit from '@tiptap/starter-kit'
import { prosemirrorJSONToYDoc, yDocToProsemirrorJSON } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import type { Project } from '../../src/domain.ts'

import { boardItems, encodeNative, openNative } from '../../src/native.ts'
import type { BoardShape } from '../../src/native.ts'
export { addShape, boardItems, createBoard, editLabel, nativeData, openNative, saveNative, type BoardShape } from '../../src/native.ts'

export const Embed = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ html: { default: '' }, height: { default: 220 } }),
  // Stripping the source on rich-text copy avoids turning a paste into executable content.
  renderHTML: () => ['div', { 'data-type': 'embed' }, '交互内容'],
})

export const writingExtensions = (readOnly = false) => [
  StarterKit.configure({
    undoRedo: false,
    link: {
      openOnClick: readOnly,
      defaultProtocol: 'https',
      HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' },
    },
    trailingNode: false,
  }),
  TaskList,
  TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: node => node.textContent || '待办事项' },
  }),
]

/** Accepts Tiptap blocks including {type:'embed', attrs:{html, height}} for sandboxed interaction. */
export function createDocument(blocks: JSONContent[] = [], title = '未命名文档'): Project {
  const schema = getSchema([...writingExtensions(), Embed])
  const content = blocks.length ? blocks : [{ type: 'paragraph' }]
  const doc = prosemirrorJSONToYDoc(schema, { type: 'doc', content }, 'default')
  return { title, kind: 'document', files: { 'document.json': encodeNative(doc, crypto.randomUUID()) } }
}

export function documentBlocks(project: Project): JSONContent[] {
  return yDocToProsemirrorJSON(openNative(project), 'default').content
}

export function readShapes(doc: Y.Doc) {
  const shapes: BoardShape[] = []
  boardItems(doc).forEach((item, id) => {
    if (!(item instanceof Y.Map)) return
    const shape = item.toJSON() as BoardShape
    if (!['note', 'text', 'rect', 'ellipse', 'pen', 'arrow'].includes(shape.type) ||
        ![shape.x, shape.y, shape.w, shape.h].every(Number.isFinite)) return
    if (shape.type === 'pen' && (!Array.isArray(shape.points) ||
        !shape.points.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])))) return
    shape.id = id
    if (!/^#[0-9a-f]{6}$/i.test(shape.color)) shape.color = '#283d37'
    if (typeof shape.text !== 'string') shape.text = ''
    shapes.push(shape)
  })
  return shapes.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
}
