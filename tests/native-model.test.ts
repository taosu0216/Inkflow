import { describe, expect, it } from 'vitest'
import { yDocToProsemirrorJSON } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import {
  addShape, boardItems, createBoard, createDocument, editLabel, openNative, readShapes, saveNative,
  type BoardShape,
} from '../web/native/model'
import { anchoredArrow, fitView, fromScreen, toScreen, zoomAt } from '../web/native/geometry'

const card: BoardShape = { id: 'a', type: 'note', x: 10, y: 30, w: 160, h: 120, text: '任务', color: '#ac8432' }

describe('native projects', () => {
  it('preserves rich text, checked tasks and a working HTML block through save and reopen', () => {
    const html = '<button onclick="this.textContent=2">1</button>'
    const project = createDocument([
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '周末' }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '散步' }] }] }] },
      { type: 'embed', attrs: { html, height: 210 } },
    ])
    const doc = openNative(project)
    const snapshot = saveNative(project, doc)
    doc.getXmlFragment('default').delete(0, 1)
    const saved = yDocToProsemirrorJSON(openNative(snapshot), 'default')
    expect(saved.content).toMatchObject([
      { type: 'heading', attrs: { level: 2 }, content: [{ text: '周末' }] },
      { type: 'taskList', content: [{ attrs: { checked: true }, content: [{ content: [{ text: '散步' }] }] }] },
      { type: 'embed', attrs: { html, height: 210 } },
    ])
  })

  it('merges simultaneous typing, movement and a new shape without undoing a peer’s work', () => {
    const project = createBoard([card])
    const first = openNative(project)
    const second = openNative(project)
    const mine = boardItems(first)
    const theirs = boardItems(second)
    const undo = new Y.UndoManager(mine)
    editLabel(mine.get('a')!, '任务 🎨')
    editLabel(theirs.get('a')!, '设计任务')
    theirs.get('a')!.set('x', 141)
    addShape(theirs, { ...card, id: 'b', text: '讨论' })
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second), 'peer')
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first), 'peer')
    expect(readShapes(first)).toEqual(readShapes(second))
    expect(readShapes(first)).toMatchObject([{ text: '设计任务 🎨', x: 141 }, { text: '讨论' }])
    undo.undo()
    expect(readShapes(openNative(saveNative(project, first)))).toMatchObject([
      { text: '设计任务', x: 141 }, { text: '讨论' },
    ])
  })

  it('keeps the pointer above the same drawing while zooming and fits distant drawings on a phone', () => {
    const pointer = { x: 325, y: 711 }
    const initial = { x: 122, y: 412, zoom: 0.5 }
    const point = fromScreen(pointer, initial)
    expect(toScreen(point, zoomAt(initial, pointer, 2))).toEqual(pointer)
    const view = fitView([card, { ...card, x: 1350, y: -1050 }], 375, 812)
    expect(toScreen(card, view).x).toBeGreaterThan(0)
    expect(toScreen({ x: 1510, y: -1050 }, view).x).toBeLessThan(375)
  })

  it('moves both arrow endpoints to the edges of their cards when the cards move', () => {
    const other = { ...card, id: 'b', x: 500 }
    const arrow: BoardShape = { ...card, type: 'arrow', id: 'c', from: 'a', to: 'b' }
    expect(anchoredArrow(arrow, [card, other])).toMatchObject({ x: 170, y: 90, w: 330, h: 0 })
    expect(anchoredArrow(arrow, [card, { ...other, x: 10, y: -500 }]))
      .toMatchObject({ x: 90, y: expect.closeTo(30), w: 0, h: -410 })
  })
})
