import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { composeNative, describeNative } from '../sdk/native.ts'
import { addShape, boardItems, createDocument, documentBlocks, openNative, readShapes, saveNative } from '../web/native/model'
import { anchoredArrow } from '../web/native/geometry'
import { publish, save } from '../src/domain'

const document = {
  title: '行程', kind: 'document',
  blocks: [
    { type: 'heading', level: 1, text: '周末' },
    { type: 'paragraph', text: '一起出发' },
    { type: 'task', text: '订票', checked: true },
    { type: 'task', text: '带伞', checked: false },
    { type: 'embed', html: '<button onclick="this.textContent=2">1</button>', height: 120 },
  ],
  manifest: { collections: { notes: 'private' }, connections: [] },
  files: { 'notes.txt': '附注' },
}

const board = {
  title: '路线', kind: 'board',
  shapes: [
    { id: 'link', type: 'arrow', from: 'start', to: 'end' },
    { id: 'start', type: 'note', x: 0, y: 0, w: 160, h: 100, text: '车站' },
    { id: 'end', type: 'ellipse', x: 300, y: 0, w: 160, h: 100, text: '公园' },
    { id: 'path', type: 'pen', x: 20, y: 130, points: [[0, 0], [3, 12], [30, 10]] },
  ],
}

describe('portable native authoring', () => {
  it('makes a real editor document from plain blocks and preserves permissions and attached files', () => {
    const draft = composeNative(document)
    expect(documentBlocks(draft)).toMatchObject([
      { type: 'heading', attrs: { level: 1 }, content: [{ text: '周末' }] },
      { type: 'paragraph', content: [{ text: '一起出发' }] },
      { type: 'taskList', content: [
        { type: 'taskItem', attrs: { checked: true } }, { type: 'taskItem', attrs: { checked: false } },
      ] },
      { type: 'embed', attrs: { html: document.blocks[4].html, height: 120 } },
    ])
    expect(describeNative(draft)).toEqual(document)
  })

  it('recreates rich text, nested lists, links, hard breaks and code written by the editor', () => {
    const draft = createDocument([
      { type: 'paragraph', content: [
        { type: 'text', text: '加粗', marks: [{ type: 'bold' }, { type: 'italic' }] },
        { type: 'hardBreak' },
        { type: 'text', text: '查看', marks: [{ type: 'link', attrs: { href: 'https://example.org' } }] },
      ] },
      { type: 'orderedList', attrs: { start: 4 }, content: [{ type: 'listItem', content: [
        { type: 'paragraph', content: [{ type: 'text', text: '步骤' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
      ] }] },
      { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: '引文' }] }] },
      { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'let x = 1\n' }] },
      { type: 'horizontalRule' },
    ])
    expect(documentBlocks(composeNative(describeNative(draft)))).toEqual(documentBlocks(draft))
  })

  it('keeps tables, callouts, highlights, alignment, inline choices and the chosen theme through JSON', () => {
    const rich = {
      title: '通知方案', kind: 'document', theme: 'paper',
      blocks: [
        { type: 'heading', level: 2, align: 'center', text: '方案' },
        { type: 'paragraph', text: [
          { text: '默认' },
          { choice: { id: 'digest', options: ['每天汇总', '每周汇总'], recommend: '每天汇总', answer: '每周汇总' } },
          { text: '发送', marks: ['highlight'] },
        ] },
        { type: 'table', header: true, rows: [
          ['事件', '方式'],
          ['付款失败', [{ text: '立刻', marks: ['bold'] }]],
          [{ colspan: 2, widths: [120, 240], blocks: [{ type: 'bullet', text: '其余进汇总' }] }],
        ] },
        { type: 'table', header: false, rows: [[{ rowspan: 2, text: '甲' }, '乙'], ['丙']] },
        { type: 'callout', tone: 'warning', blocks: [{ type: 'paragraph', text: '安全提醒不能关闭' }] },
      ],
    }
    expect(describeNative(composeNative(rich))).toEqual(rich)
  })

  it('reads the new blocks back from what the editor itself writes', () => {
    const cell = (type: string, text: string) => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null },
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
    const draft = createDocument([
      { type: 'table', content: [
        { type: 'tableRow', content: [cell('tableHeader', '项目'), cell('tableHeader', '状态')] },
        { type: 'tableRow', content: [cell('tableCell', '模板'), cell('tableCell', '完成')] },
      ] },
      { type: 'callout', attrs: { tone: 'tip' }, content: [{ type: 'paragraph', content: [
        { type: 'text', text: '选择 ' },
        { type: 'choice', attrs: { id: 'q', options: '甲\n乙', recommend: null, answer: null } },
      ] }] },
      { type: 'paragraph', attrs: { textAlign: 'right' }, content: [{ type: 'text', text: '落款' }] },
    ])
    expect(describeNative(draft)).toMatchObject({ blocks: [
      { type: 'table', header: true, rows: [['项目', '状态'], ['模板', '完成']] },
      { type: 'callout', tone: 'tip', blocks: [{ text: [{ text: '选择 ' }, { choice: { id: 'q', options: ['甲', '乙'] } }] }] },
      { type: 'paragraph', align: 'right', text: '落款' },
    ] })
    expect(documentBlocks(composeNative(describeNative(draft)))).toEqual(documentBlocks(draft))
  })

  it('resolves forward references and keeps shape identifiers, handwriting and changes from a peer', () => {
    const draft = composeNative(board)
    const doc = openNative(draft)
    const items = boardItems(doc)
    items.get('end')!.set('x', 420)
    addShape(items, { id: 'new', type: 'text', x: 10, y: 150, w: 180, h: 46, text: '同伴', color: '#123456' })
    const reopened = openNative(composeNative(describeNative(saveNative(draft, doc))))
    const shapes = readShapes(reopened)
    expect(shapes).toEqual(readShapes(doc))
    expect(anchoredArrow(shapes[0], shapes)).toMatchObject({ x: 160, y: 50, w: 260, h: 0 })
  })

  it('keeps the published version stable when an author replaces a draft by revision', () => {
    const draft = composeNative(document)
    const released = publish({ draft, revision: 1, published: null }, 1)!
    const next = composeNative({ ...describeNative(draft), title: '修改' })
    const current = save(released, 1, next)!
    expect(save(current, 1, draft)).toBeNull()
    expect(describeNative(current.published!)).toEqual(document)
    expect(current.draft.title).toBe('修改')
  })

  it('rejects a newer editor format rather than dropping unknown content', () => {
    const draft = composeNative(document)
    const doc = openNative(draft)
    doc.getXmlFragment('default').push([new Y.XmlElement('futureWidget')])
    expect(() => describeNative(saveNative(draft, doc))).toThrow()
    const drawing = composeNative(board)
    const shared = openNative(drawing)
    boardItems(shared).get('start')!.set('newField', 'keep')
    expect(() => describeNative(saveNative(drawing, shared))).toThrow()
  })

  it.each([
    null,
    { kind: 'document', title: '未确认' },
    { ...document, title: ' ' },
    { ...document, files: { 'document.json': 'overwrite' } },
    { ...document, manifest: { collections: { demo: 'anyone' } } },
    { ...document, blocks: [{ type: 'task', text: '事项', checked: 'false' }] },
    { ...document, blocks: [{ type: 'embed', html: '' }] },
    { ...document, theme: 'neon' },
    { ...document, blocks: [{ type: 'table', rows: [] }] },
    { ...document, blocks: [{ type: 'table', rows: [['甲', '乙'], ['丙']] }] },
    { ...document, blocks: [{ type: 'table', rows: [[{ rowspan: 2, text: '甲' }]] }] },
    { ...document, blocks: [{ type: 'callout', tone: 'danger', blocks: [{ type: 'paragraph', text: '注意' }] }] },
    { ...document, blocks: [{ type: 'paragraph', align: 'top', text: '甲' }] },
    { ...document, blocks: [{ type: 'paragraph', text: [{ choice: { options: ['甲'] } }] }] },
    { ...document, blocks: [{ type: 'paragraph', text: [{ choice: { options: ['甲', '乙'], recommend: '丙' } }] }] },
    { ...document, blocks: [{ type: 'paragraph', text: '字'.repeat(201000) }] },
    { ...board, shapes: [board.shapes[1], board.shapes[1]] },
    { ...board, shapes: [board.shapes[0]] },
    { ...board, shapes: [{ ...board.shapes[1], x: Infinity }] },
    { ...board, shapes: [{ ...board.shapes[1], h: -3 }] },
    { ...board, shapes: [{ ...board.shapes[1], type: 'unknown' }] },
  ])('refuses an invalid composition (%#)', input => {
    expect(() => composeNative(input)).toThrow()
  })
})
