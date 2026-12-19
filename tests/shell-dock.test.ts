import { expect, it } from 'vitest'
import { dockPosition, panelPosition, anchorPoint } from '../web/shell/geometry'

it('keeps a dragged or expanded launcher within reach after rotating a phone', () => {
  const viewport = { width: 320, height: 620 }
  expect(dockPosition({ x: 770, y: 580 }, viewport, { width: 148, height: 48 })).toEqual({ x: 162, y: 562 })
  expect(dockPosition({ x: -90, y: -3 }, viewport, { width: 44, height: 44 })).toEqual({ x: 10, y: 10 })
})

it('keeps controls on screen even when the launcher is near the center in landscape', () => {
  for (const viewport of [{ width: 320, height: 560 }, { width: 720, height: 310 }, { width: 1280, height: 768 }]) {
    for (const x of [0, viewport.width / 2, viewport.width - 40]) {
      for (const y of [5, viewport.height / 2, viewport.height - 40]) {
        const panel = panelPosition({ x, y, width: 140, height: 48 }, viewport)
        expect(panel.left).toBeGreaterThanOrEqual(8)
        expect(panel.left + panel.width).toBeLessThanOrEqual(viewport.width - 8)
        expect(panel.maxHeight).toBeGreaterThanOrEqual(220)
        expect(('top' in panel ? panel.top : panel.bottom) + panel.maxHeight).toBeLessThanOrEqual(viewport.height - 8)
      }
    }
  }
})

it('displays only bounded annotation points, leaving text anchors as text', () => {
  expect(anchorPoint('view:32.4,84')).toEqual({ x: 32.4, y: 84 })
  for (const value of ['view:1000,2', 'view:2,-1', 'view:NaN,0', 'view:1,2px', '标题', undefined]) {
    expect(anchorPoint(value)).toBeUndefined()
  }
})
