import { getSchema, Node, type AnyExtension, type JSONContent } from '@tiptap/core'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import CodeBlock from '@tiptap/extension-code-block'
import Highlight from '@tiptap/extension-highlight'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import StarterKit from '@tiptap/starter-kit'
import { prosemirrorJSONToYDoc, yDocToProsemirrorJSON } from '@tiptap/y-tiptap'
import { Fragment } from '@tiptap/pm/model'
import * as Y from 'yjs'
import type { Project } from '../../src/domain.ts'

import { assetPattern, readReviewBlock, reviewTypes } from '../../src/review.ts'
import { calendarPlainNodes } from './doc/calendar/nodes.ts'
import { decideNodes } from './doc/decide/model.ts'
import { blockFields, boardIcons, boardItems, boardShapeTypes, boardStyles, encodeNative, openNative } from '../../src/native.ts'
import type { BoardShape } from '../../src/native.ts'
export { addShape, boardItems, createBoard, documentSettings, documentTheme, editLabel, nativeData, openNative, saveNative, type BoardShape } from '../../src/native.ts'

/** Text typed inside a block that is otherwise one piece: a caption, a snippet's source. It merges like any other text. */
export const Words = Node.create({
  name: 'words', content: 'text*', marks: '', selectable: false, code: true,
  renderHTML: () => ['span', { 'data-type': 'words' }, 0],
})

export const Embed = Node.create({
  name: 'embed',
  group: 'block',
  content: 'words*',
  atom: true,
  isolating: true,
  draggable: true,
  addAttributes: () => ({ html: { default: '' }, height: { default: 220 } }),
  // Stripping the source on rich-text copy avoids turning a paste into executable content.
  renderHTML: () => ['div', { 'data-type': 'embed' }, '交互内容'],
})

export type Tone = 'note' | 'tip' | 'warning'
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes: () => ({
    tone: {
      default: 'note',
      parseHTML: node => ['tip', 'warning'].includes(node.dataset.tone ?? '') ? node.dataset.tone : 'note',
      renderHTML: ({ tone }) => ({ 'data-tone': tone }),
    },
  }),
  parseHTML: () => [{ tag: 'aside[data-type="callout"]' }],
  renderHTML: ({ HTMLAttributes }) => ['aside', { ...HTMLAttributes, 'data-type': 'callout' }, 0],
})

/** A question inside a sentence. The answer is part of the document, so an assistant can read it back. */
export const Choice = Node.create({
  name: 'choice',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({
    id: { default: null, rendered: false },
    options: { default: '', parseHTML: node => node.dataset.options ?? '', renderHTML: a => ({ 'data-options': a.options }) },
    recommend: { default: null, parseHTML: node => node.dataset.recommend || null, renderHTML: a => a.recommend ? { 'data-recommend': a.recommend } : {} },
    answer: { default: null, parseHTML: node => node.dataset.answer || null, renderHTML: a => a.answer ? { 'data-answer': a.answer } : {} },
  }),
  parseHTML: () => [{ tag: 'span[data-type="choice"]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', { ...HTMLAttributes, 'data-type': 'choice' }, node.attrs.answer || '待选择'],
  renderText: ({ node }) => node.attrs.answer || '［待选择：' + node.attrs.options.split('\n').join(' / ') + '］',
})

/** A person named in a sentence. The name is stored so the text reads well after someone leaves. */
export const Mention = Node.create({
  name: 'mention', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({
    name: { default: '', parseHTML: node => node.dataset.name ?? '', renderHTML: a => ({ 'data-name': a.name }) },
    id: { default: null, parseHTML: node => node.dataset.person || null, renderHTML: a => a.id ? { 'data-person': a.id } : {} },
  }),
  parseHTML: () => [{ tag: 'span[data-type="mention"]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', { ...HTMLAttributes, 'data-type': 'mention', class: 'ink-mention' }, '@' + node.attrs.name],
  renderText: ({ node }) => '@' + node.attrs.name,
})

/** Another work named in a sentence, in one piece. The title is stored, so it reads well for someone who may not open it. */
export const Work = Node.create({
  name: 'work', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({
    id: { default: '', parseHTML: node => node.dataset.work ?? '', renderHTML: a => ({ 'data-work': a.id, href: '/room/' + a.id }) },
    title: { default: '', parseHTML: node => node.dataset.title ?? '', renderHTML: a => ({ 'data-title': a.title }) },
    kind: { default: null, parseHTML: node => node.dataset.kind || null, renderHTML: a => a.kind ? { 'data-kind': a.kind } : {} },
  }),
  // Ahead of the ordinary link, which would keep only the words.
  parseHTML: () => [{ tag: 'a[data-work]', priority: 100 }],
  renderHTML: ({ node, HTMLAttributes }) => ['a', { ...HTMLAttributes, class: 'ink-work' }, node.attrs.title],
  renderText: ({ node }) => '《' + node.attrs.title + '》',
})

/** A day in a sentence. Stored as a plain date, so it means the same day for every reader. */
export const Day = Node.create({
  name: 'date', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({ value: { default: '', parseHTML: node => node.getAttribute('datetime') ?? '', renderHTML: a => ({ datetime: a.value }) } }),
  parseHTML: () => [{ tag: 'time[data-type="date"]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['time', { ...HTMLAttributes, 'data-type': 'date', class: 'ink-date' }, node.attrs.value],
  renderText: ({ node }) => node.attrs.value,
})

/** Where a sentence comes from. The words it rests on travel with it, so they can be read without leaving the page. */
export const Cite = Node.create({
  name: 'cite', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({
    title: { default: '', parseHTML: node => (node.dataset.title ?? '').slice(0, 120), renderHTML: a => ({ 'data-title': a.title }) },
    href: { default: null, parseHTML: node => /^https?:\/\//i.test(node.dataset.source ?? '') ? node.dataset.source : null, renderHTML: a => a.href ? { 'data-source': a.href } : {} },
    quote: { default: null, parseHTML: node => node.dataset.quote?.slice(0, 1000) || null, renderHTML: a => a.quote ? { 'data-quote': a.quote } : {} },
  }),
  parseHTML: () => [{ tag: 'span[data-type="cite"]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', { ...HTMLAttributes, 'data-type': 'cite' }, '［' + node.attrs.title + '］'],
  renderText: ({ node }) => '［' + node.attrs.title + '］',
})

/** One value per block keeps two editors from merging halves of a list. */

/** Pasted HTML may come from anywhere. Only content the room would accept becomes a block. */
function readable(type: string, data: string | null) {
  try { return !!readReviewBlock({ type, ...JSON.parse(data!) }) } catch { return false }
}
export const reviewNodes = reviewTypes.map(name => Node.create({
  name, group: 'block', atom: true, draggable: true,
  ...blockFields[name] && { content: 'words*', isolating: true },
  // The content travels with a copy. The editor itself keeps a fuller copy (see doc/clipboard.ts);
  // this one is what still arrives in another browser.
  addAttributes: () => Object.fromEntries([['data', { default: '{}', parseHTML: (element: HTMLElement) => element.getAttribute('data-block'), renderHTML: (attributes: Record<string, unknown>) => ({ 'data-block': attributes.data }) }],
    ...(blockFields[name] ?? []).map(key => [key, { default: null, rendered: false }])]),
  parseHTML: () => [{ tag: `div[data-type="${name}"]`, getAttrs: element => readable(name, element.getAttribute('data-block')) ? null : false, getContent: () => Fragment.empty }],
  renderHTML: ({ HTMLAttributes }) => ['div', { 'data-type': name, ...HTMLAttributes }, '评审内容'],
}))

/** A poll is written like a list: a question, then one line for each option. Votes live in the room, not in the text. */
export const PollTitle = Node.create({
  name: 'pollTitle', content: 'inline*', defining: true,
  parseHTML: () => [{ tag: 'p[data-type="poll-title"]', priority: 60 }],
  renderHTML: () => ['p', { 'data-type': 'poll-title', class: 'ink-poll-title' }, 0],
})
export const PollOption = Node.create({
  name: 'pollOption', content: 'paragraph (paragraph | image)*', defining: true,
  // The name travels with a cut or a drag, so that the votes follow. A copy is given a new one.
  addAttributes: () => ({ id: { default: null, keepOnSplit: false, parseHTML: node => node.getAttribute('data-id'), renderHTML: a => a.id ? { 'data-id': a.id } : {} } }),
  parseHTML: () => [{ tag: 'div[data-type="poll-option"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-type': 'poll-option' }, 0],
})
export const Poll = Node.create({
  // Two people can each remove one of the last two options. The poll must survive that.
  name: 'poll', group: 'block', content: 'pollTitle pollOption*', defining: true, isolating: true, draggable: true,
  addAttributes: () => ({
    id: { default: null, parseHTML: node => node.getAttribute('data-id'), renderHTML: a => a.id ? { 'data-id': a.id } : {} },
    multiple: { default: false, parseHTML: node => node.hasAttribute('data-multiple'), renderHTML: a => a.multiple ? { 'data-multiple': '' } : {} },
    closed: { default: false, rendered: false },
    anonymous: { default: false, parseHTML: node => node.hasAttribute('data-anonymous'), renderHTML: a => a.anonymous ? { 'data-anonymous': '' } : {} },
  }),
  parseHTML: () => [{ tag: 'section[data-type="poll"]' }],
  renderHTML: ({ HTMLAttributes }) => ['section', { ...HTMLAttributes, 'data-type': 'poll' }, 0],
})

// The interactive editor replaces some nodes with a richer view of the same schema.
const plainNodes = [CodeBlock, Callout, Choice, Mention, Work, Day, Cite, Embed, PollTitle, PollOption, Poll, ...calendarPlainNodes, ...reviewNodes, ...decideNodes]

export const writingExtensions = (readOnly = false, nodes: AnyExtension[] = plainNodes) => [
  ...nodes,
  Words,
  Highlight,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Table.configure({ resizable: !readOnly, renderWrapper: true, cellMinWidth: 72 }),
  TableRow, TableHeader, TableCell,
  StarterKit.configure({
    undoRedo: false,
    codeBlock: false,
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
  const schema = getSchema(writingExtensions())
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
    if (!boardShapeTypes.includes(shape.type) ||
        ![shape.x, shape.y, shape.w, shape.h].every(Number.isFinite)) return
    if (shape.type === 'pen' && (!Array.isArray(shape.points) ||
        !shape.points.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])))) return
    shape.id = id
    if (!/^#[0-9a-f]{6}$/i.test(shape.color)) shape.color = '#1d1c1a'
    if (typeof shape.text !== 'string') shape.text = ''
    if (shape.type === 'icon' && !boardIcons.includes(shape.icon ?? '')) return
    if (shape.type === 'image' && !assetPattern.test(shape.src ?? '')) return
    if (shape.alt !== undefined && typeof shape.alt !== 'string') delete shape.alt
    // A newer editor may store a style that this one cannot draw.
    for (const [name, values] of Object.entries(boardStyles)) {
      const key = name as keyof typeof boardStyles
      if (shape[key] !== undefined && !values.some(value => value === shape[key])) delete shape[key]
    }
    for (const key of ['bend', 'rotation', 'opacity'] as const) if (!Number.isFinite(shape[key])) delete shape[key]
    shapes.push(shape)
  })
  return shapes.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
}
