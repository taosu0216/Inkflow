import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { boardFields, boardIcons, boardItems, boardShapeTypes, composeNative, describeNative, openNative, patchNative } from '../src/native'
import { iconLabel, iconNames, findIcons } from '../web/native/board/icons'
import { outline } from '../web/native/board/sketch'
import { cameraOf, followView, leading, type Mate } from '../web/native/board/presence'
import {
  anchorAt, anchoredArrow, arrange, bounds, center, curve, relayer, resizeBox, rotate, snap,
} from '../web/native/geometry'
import type { BoardShape } from '../web/native/model'

const compose = (...shapes: object[]) => composeNative({ kind: 'board', title: '画板', shapes })
const read = (project: ReturnType<typeof compose>) => (describeNative(project) as { shapes: BoardShape[] }).shapes
const card = (id: string, x: number, y = 0, extra: Partial<BoardShape> = {}): BoardShape =>
  ({ id, type: 'rect', x, y, w: 100, h: 60, color: '#1d1c1a', order: x, ...extra })

describe('board format', () => {
  it('keeps an old drawing free of new fields', () => {
    const old = { id: 'a', type: 'rect', x: 1, y: 2, w: 90, h: 80, text: '入口', color: '#293c36', order: 0 }
    expect(read(compose(old))).toEqual([old])
  })

  it('round-trips every shape with all the styles it understands', () => {
    const values: Partial<BoardShape> = {
      fill: 'solid', stroke: 'dashed', size: 'xl', font: 'hand', align: 'right', heads: 'both', opacity: .4,
      rotation: 30, bend: -24, group: 'g', icon: 'rocket', points: [[0, 0], [4, 6]],
    }
    const shapes = boardShapeTypes.map((type, order) => ({
      id: type, type, x: order * 10, y: 5, w: 90, h: 70, color: '#387cce', order, text: '',
      ...Object.fromEntries(boardFields(type).filter(key => key in values).map(key => [key, values[key]])),
    }))
    expect(read(compose(...shapes))).toEqual(shapes)
  })

  it.each([
    { type: 'rect', x: 0, y: 0, fill: 'red' }, { type: 'rect', x: 0, y: 0, size: 12 }, { type: 'rect', x: 0, y: 0, opacity: 0 },
    { type: 'rect', x: 0, y: 0, rotation: '9' }, { type: 'rect', x: 0, y: 0, bend: 4 }, { type: 'note', x: 0, y: 0, stroke: 'draw' },
    { type: 'rect', x: 0, y: 0, group: '' }, { type: 'icon', x: 0, y: 0 }, { type: 'icon', x: 0, y: 0, icon: '<svg onload=alert(1)>' },
    { type: 'icon', x: 0, y: 0, icon: 'constructor' }, { type: 'pen', points: [[0, 0]], x: 0, y: 0, text: '字' }, { type: 'blob', x: 0, y: 0 },
  ])('refuses an unknown style or shape (%#)', shape => { expect(() => compose(shape)).toThrow() })

  it('merges a style change with a peer who moves the same shape', () => {
    const project = compose({ id: 'a', type: 'star', x: 0, y: 0 })
    const peer = openNative(project)
    boardItems(peer).get('a')!.set('x', 70)
    const { delta } = patchNative(project, [{ op: 'update', id: 'a', changes: { fill: 'solid', rotation: 45 } }])
    Y.applyUpdate(peer, delta!)
    expect(boardItems(peer).get('a')!.toJSON()).toMatchObject({ x: 70, fill: 'solid', rotation: 45 })
  })

  it('can draw and find every icon that the format accepts', () => {
    expect([...iconNames].sort()).toEqual([...boardIcons].sort())
    expect(findIcons('火箭')).toEqual(['rocket'])
    expect(findIcons('git-br')).toEqual(['git-branch'])
    expect(iconNames.every(name => /\p{Script=Han}/u.test(iconLabel(name)))).toBe(true)
  })
})

describe('board geometry', () => {
  it('keeps the opposite corner in place while a turned shape is resized', () => {
    const shape = card('a', 10, 20, { rotation: 30 })
    const fixed = (s: BoardShape) => rotate({ x: s.x, y: s.y }, center(s), s.rotation)
    const next = resizeBox(shape, 'se', { x: 260, y: 240 }, { w: 24, h: 24 })
    expect(fixed(next).x).toBeCloseTo(fixed(shape).x)
    expect(fixed(next).y).toBeCloseTo(fixed(shape).y)
    const even = resizeBox(card('a', 0), 'e', { x: 200, y: 0 }, { w: 24, h: 24 }, { ratio: true })
    expect(even).toMatchObject({ w: 200, h: 120 })
    expect(resizeBox(card('a', 0), 'w', { x: 900, y: 0 }, { w: 24, h: 24 })).toMatchObject({ x: 76, w: 24 })
  })

  it('snaps to a neighbour’s centre and draws a guide through both shapes', () => {
    const { shift, guides } = snap({ x: 3, y: 200, w: 100, h: 60 }, [card('b', 0)], 6)
    expect(shift).toEqual({ x: -3, y: 0 })
    expect(guides).toEqual([{ from: { x: 0, y: 0 }, to: { x: 0, y: 260 } }])
    expect(snap({ x: 20, y: 200, w: 100, h: 60 }, [card('b', 0)], 6).guides).toEqual([])
  })

  it('ends arrows on the real outline, also after a turn', () => {
    const arrow: BoardShape = { ...card('l', 0), type: 'arrow', from: 'a', to: 'b' }
    const diamond = card('a', 0, 0, { type: 'diamond' })
    expect(anchoredArrow(arrow, [diamond, card('b', 300)])).toMatchObject({ x: 100, y: 30, w: 200, h: 0 })
    const upright = card('a', 0, 0, { rotation: 90 })
    expect(anchoredArrow(arrow, [upright, card('b', 300)]).x).toBeCloseTo(80)
    const bent = anchoredArrow({ ...arrow, bend: 80 }, [card('a', 0), card('b', 300)])
    expect(bent.y).toBeLessThan(30)
    expect(curve(bent).middle.y).toBeLessThan(bent.y - 70)
  })

  it('prefers a shape over the frame around it as an arrow target', () => {
    const frame = card('f', -50, -50, { type: 'frame', w: 400, h: 300 })
    expect(anchorAt([card('a', 0), frame], { x: 20, y: 20 })).toBe('a')
    expect(anchorAt([card('a', 0), frame], { x: 200, y: 100 })).toBe('f')
  })

  it('measures turned shapes, so a comment keeps pointing at the centre', () => {
    const box = bounds([card('a', 0, 0, { rotation: 90 })])
    expect(box.w).toBeCloseTo(60)
    expect(box.h).toBeCloseTo(100)
    expect(center(box).x).toBeCloseTo(50)
    expect(center(box).y).toBeCloseTo(30)
  })

  it('aligns, spaces and reorders without touching other shapes', () => {
    const shapes = [card('a', 0), card('b', 110, 40), card('c', 400, 90)]
    expect(arrange(shapes, 'across').get('b')).toEqual({ x: 90, y: 0 })
    expect(arrange(shapes, 'bottom').get('a')).toEqual({ x: 0, y: 90 })
    expect(relayer(shapes, ['a'], 'front').get('a')).toBeGreaterThan(400)
    const forward = relayer(shapes, ['a'], 'forward').get('a')!
    expect(forward).toBeGreaterThan(110)
    expect(forward).toBeLessThan(400)
    expect(relayer(shapes, ['c'], 'front').get('c')).toBeGreaterThan(110)
    expect(relayer(shapes, ['a', 'b', 'c'], 'back').size).toBe(0)
  })

  it('sketches the same outline every time and stays inside the box', () => {
    const oval = card('o', 0, 0, { type: 'ellipse', stroke: 'draw' })
    expect(outline(oval)).toBe(outline({ ...oval, x: 90 }))
    const numbers = outline(oval).match(/-?\d+(?:\.\d+)?/g)!.map(Number)
    expect(Math.min(...numbers)).toBe(0)
    expect(Math.max(...numbers)).toBe(100)
  })

  it('follows through a chain of people and refuses a circle', () => {
    const mate = (id: number, following?: number): Mate => ({ id, name: '同伴', color: '#1d876b', selection: [], laser: false, chat: '', following })
    expect(leading([mate(2, 3), mate(3)], 2, 1)?.id).toBe(3)
    expect(leading([mate(2, 1)], 2, 1)).toBeUndefined()
    expect(leading([mate(2, 3), mate(3, 2)], 2, 1)).toBeUndefined()
    expect(leading([], 2, 1)).toBeUndefined()
  })

  it('shows a follower the whole area that a teammate sees', () => {
    const camera = cameraOf({ x: -200, y: 40, zoom: 2 }, 1000, 800)
    const view = followView(camera, 500, 800)
    expect(view.zoom).toBe(1)
    expect({ x: (250 - view.x) / view.zoom, y: (400 - view.y) / view.zoom }).toEqual({ x: camera.x, y: camera.y })
  })
})
