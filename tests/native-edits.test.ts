import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { boardItems, composeNative, describeNative, nativeData, openNative, patchNative, saveNative } from '../src/native'

const task = (text: string) => ({ type: 'task', text, checked: false })
const doc = composeNative({
  title: '展览安排', kind: 'document',
  blocks: [
    { type: 'heading', text: '周五', level: 1 },
    task('签到'), task('点灯'), { ...task('讲解'), children: [{ type: 'bullet', text: '纸本' }] },
    { type: 'embed', html: '<button>报名</button>', height: 120 },
  ],
  files: { 'notes.txt': '纪要' }, manifest: { collections: { notes: 'private' } },
})
const board = composeNative({
  title: '动线', kind: 'board', shapes: [
    { type: 'note', id: 'in', x: 0, y: 0, text: '入口🦊展台' },
    { type: 'note', id: 'out', x: 400, y: 0, text: '出口' },
    { type: 'arrow', id: 'path', from: 'in', to: 'out' },
  ],
})

describe('native edits during collaboration', () => {
  it('counts visible list entries and preserves a peer’s caret, text and embedded comment', () => {
    const peer = openNative(doc)
    const root = peer.getXmlFragment('default')
    const list = root.get(1) as Y.XmlElement
    const item = list.get(2) as Y.XmlElement
    const text = (item.get(0) as Y.XmlElement).get(0) as Y.XmlText
    const caret = Y.createRelativePositionFromTypeIndex(text, 1)
    const embed = Y.createRelativePositionFromTypeIndex(root, 2)
    const { draft, delta } = patchNative(doc, [
      { op: 'splice', index: 2, deleteCount: 1, blocks: [task('开灯'), task('关窗')] },
      { op: 'splice', index: 0, deleteCount: 1, blocks: [] },
    ])
    expect(nativeData(draft).epoch).toBe(nativeData(doc).epoch)
    expect(draft.files['notes.txt']).toBe('纪要')
    expect(draft.files['inkflow.json']).toBe(doc.files['inkflow.json'])
    text.insert(0, '现场')
    Y.applyUpdate(peer, delta!)
    Y.applyUpdate(peer, delta!)
    expect(root.get(0)).toBe(list)
    expect(list.get(3)).toBe(item)
    expect(Y.createAbsolutePositionFromRelativePosition(caret, peer)?.index).toBe(3)
    expect(Y.createAbsolutePositionFromRelativePosition(embed, peer)?.index).toBe(1)
    expect(describeNative(saveNative(doc, peer))).toMatchObject({
      blocks: [task('签到'), task('开灯'), task('关窗'),
        { text: '现场讲解', children: [{ text: '纸本' }] }, { type: 'embed' }],
    })
    expect(describeNative(doc)).toMatchObject({ blocks: [
      { text: '周五' }, task('签到'), task('点灯'), task('讲解'), { type: 'embed' },
    ] })
  })

  it('splits a task list around a new paragraph, keeping the larger side live', () => {
    const peer = openNative(doc)
    const root = peer.getXmlFragment('default')
    const old = root.get(1) as Y.XmlElement
    const oldItem = old.get(1)
    const { draft, delta } = patchNative(doc, [
      { op: 'splice', index: 2, deleteCount: 0, blocks: [{ type: 'paragraph', text: '中场' }] },
    ])
    Y.applyUpdate(peer, delta!)
    expect(root.get(3)).toBe(old)
    expect(old.get(0)).toBe(oldItem)
    expect(describeNative(draft)).toMatchObject({ blocks: [
      { text: '周五' }, task('签到'), { text: '中场' }, task('点灯'), task('讲解'), { type: 'embed' },
    ] })
    expect(describeNative(saveNative(doc, peer))).toEqual(describeNative(draft))
  })

  it('replays multiple edits in order, including an empty page and explicit list numbering', () => {
    const { draft } = patchNative(doc, [
      { op: 'splice', index: 0, deleteCount: 5, blocks: [] },
      { op: 'splice', index: 0, deleteCount: 0, blocks: [
        { type: 'number', text: '甲', start: 7 }, { type: 'number', text: '乙' },
        { type: 'number', text: '丙', start: 3 },
      ] },
      { op: 'splice', index: 1, deleteCount: 1, blocks: [{ type: 'number', text: '丁' }] },
    ])
    expect(describeNative(draft)).toMatchObject({ blocks: [
      { type: 'number', text: '甲', start: 7 }, { type: 'number', text: '丁' },
      { type: 'number', text: '丙', start: 3 },
    ] })
    const empty = patchNative(draft, [{ op: 'splice', index: 0, deleteCount: 3, blocks: [] }])
    expect(describeNative(empty.draft)).toMatchObject({ blocks: [{ type: 'paragraph', text: '' }] })
  })

  it('does not inherit the removed numbering when the first item is replaced', () => {
    const ordered = composeNative({ title: '时间', kind: 'document', blocks: [
      { type: 'number', text: '旧稿', start: 6 }, { type: 'number', text: '结尾' },
    ] })
    const { draft } = patchNative(ordered, [
      { op: 'splice', index: 0, deleteCount: 1, blocks: [{ type: 'number', text: '新稿' }] },
    ])
    expect(describeNative(draft)).toMatchObject({ blocks: [{ start: 1, text: '新稿' }, { text: '结尾' }] })
  })

  it('continues numbering across a removed separator while keeping both commented items', () => {
    const ordered = composeNative({ title: '安排', kind: 'document', blocks: [
      { type: 'number', text: '到场', start: 6 }, { type: 'divider' },
      { type: 'number', text: '删去' }, { type: 'number', text: '离场' },
    ] })
    const peer = openNative(ordered)
    const root = peer.getXmlFragment('default')
    const before = (root.get(0) as Y.XmlElement).get(0)
    const after = (root.get(2) as Y.XmlElement).get(1)
    const { draft, delta } = patchNative(ordered, [{ op: 'splice', index: 1, deleteCount: 2, blocks: [] }])
    Y.applyUpdate(peer, delta!)
    expect((root.get(0) as Y.XmlElement).get(0)).toBe(before)
    expect((root.get(1) as Y.XmlElement).get(0)).toBe(after)
    expect(describeNative(draft)).toMatchObject({ blocks: [{ start: 6, text: '到场' }, { start: 7, text: '离场' }] })
  })

  it('sends a small delta for a long document and reports capacity errors separately', () => {
    const long = composeNative({ kind: 'document', title: '说明', blocks: [
      { type: 'paragraph', text: '甲'.repeat(175000) },
    ] })
    const insert = (text: string) => ({ op: 'splice', index: 1, deleteCount: 0, blocks: [task(text)] })
    expect(patchNative(long, [insert('校对')]).delta!.byteLength).toBeLessThan(500)
    expect(() => patchNative(long, [insert('乙'.repeat(30000))])).toThrow(RangeError)
  })

  it('changes a note without replacing its text or overwriting concurrent typing and movement', () => {
    const peer = openNative(board)
    const items = boardItems(peer)
    const note = items.get('in')!
    const text = note.get('text') as Y.Text
    const caret = Y.createRelativePositionFromTypeIndex(text, 5)
    const { draft, delta } = patchNative(board, [
      { op: 'update', id: 'in', changes: { x: 25, text: '入口🦉展台' } },
      { op: 'add', shape: { type: 'arrow', id: 'second', from: 'out', to: 'more' } },
      { op: 'add', shape: { type: 'rect', id: 'more', x: 800, y: 0 } },
    ])
    note.set('y', 60)
    text.insert(text.length, ' A')
    Y.applyUpdate(peer, delta!)
    expect(items.get('in')).toBe(note)
    expect(note.get('text')).toBe(text)
    expect(text.toString()).toBe('入口🦉展台 A')
    expect(Y.createAbsolutePositionFromRelativePosition(caret, peer)?.index).toBe(5)
    expect(note.get('x')).toBe(25)
    expect(note.get('y')).toBe(60)
    expect(items.get('second')?.get('to')).toBe('more')
    expect(nativeData(draft).epoch).toBe(nativeData(board).epoch)
  })

  it('validates the final set of connections and leaves no partial writes', () => {
    const remove = { op: 'remove', id: 'in' }
    expect(() => patchNative(board, [remove])).toThrow()
    expect(() => patchNative(board, [remove, remove])).toThrow()
    expect(() => patchNative(board, [{ op: 'add', shape: { type: 'rect', id: 'in', x: 0, y: 0 } }])).toThrow()
    const { delta } = patchNative(board, [remove, { op: 'remove', id: 'path' }])
    const peer = openNative(board)
    Y.applyUpdate(peer, delta!)
    expect([...boardItems(peer).keys()]).toEqual(['out'])
    expect(boardItems(openNative(board)).size).toBe(3)
  })

  it('rejects invalid edits and limits the batch without changing the source', () => {
    const noChange = { op: 'splice', index: 0, deleteCount: 0, blocks: [] }
    expect(patchNative(doc, Array(64).fill(noChange)).delta).toBeUndefined()
    for (const changes of [[], Array(65).fill(noChange), [{ ...noChange, index: 6 }],
      [{ ...noChange, deleteCount: -1 }], [{ ...noChange, index: 4, deleteCount: 2 }],
      [{ ...noChange, index: 1.5 }], [{ ...noChange, extra: true }],
      [{ ...noChange, blocks: [{ type: 'heading', text: '错', level: 7 }] }],
      [{ op: 'remove', id: 'in' }]]) expect(() => patchNative(doc, changes)).toThrow()
    for (const changes of [{ type: 'pen' }, { id: 'x' }, { w: -1 }, { size: 12 }, { from: 'out' }])
      expect(() => patchNative(board, [{ op: 'update', id: 'in', changes }])).toThrow()
    expect(() => patchNative(board, [noChange])).toThrow()
  })
})
