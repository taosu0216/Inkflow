import { afterEach, expect, it, vi } from 'vitest'
import { captureAnchor, parseAnchor, registerAnchors, resolveAnchor } from '../web/shell/anchors'

afterEach(() => vi.unstubAllGlobals())

it('keeps old screen marks proportional on resize and leaves plain-text quotes alone', async () => {
  vi.stubGlobal('innerWidth', 1376)
  vi.stubGlobal('innerHeight', 890)
  const value = await captureAnchor(null, { x: 344, y: 445 })
  vi.stubGlobal('innerWidth', 375)
  vi.stubGlobal('innerHeight', 812)
  const surface = new EventTarget() as Element
  expect(resolveAnchor(surface, value)).toEqual({ x: 93.75, y: 406 })
  expect(resolveAnchor(surface, '集合地点')).toBeUndefined()
})

it('keeps invalid coordinates, oversized IDs and unrelated text out of the renderer', async () => {
  const surface = Object.assign(new EventTarget(), { closest: () => surface }) as unknown as Element
  const resolve = vi.fn()
  const { dispose } = registerAnchors(surface, { capture: () => undefined, resolve })
  for (const value of [
    'ink:1:{"kind":"board","epoch":"","x":1e999,"y":23}',
    'ink:1:{"kind":"embed","epoch":"","x":0,"y":-0.5,"position":"AAA="}',
    'ink:1:{"kind":"text","epoch":"","offset":8,"position":"invalid!"}',
    'ink:1:' + JSON.stringify({ kind: 'board', epoch: '', id: '字'.repeat(500), x: 0, y: 1 }),
    'ink:1:这是一段引文',
  ]) {
    expect(resolveAnchor(surface, value)).toBeUndefined()
  }
  expect(resolve).not.toHaveBeenCalled()
  dispose()
})

it('a replaced editor cannot unregister its successor or resolve comments from another surface', async () => {
  const surface = Object.assign(new EventTarget(), { closest: () => surface }) as unknown as Element
  const other = new EventTarget() as Element
  const content = { kind: 'board', epoch: 'session-1', x: -80, y: -55 } as const
  const point = { x: 300, y: 350 }
  const old = registerAnchors(surface, { capture: () => content, resolve: () => null })
  const value = await captureAnchor(surface, point)
  expect(parseAnchor(value)).toEqual(content)
  const current = registerAnchors(surface, { capture: () => content, resolve: () => point })
  old.dispose()
  expect(resolveAnchor(surface, value)).toEqual(point)
  expect(resolveAnchor(other, value)).toBeUndefined()
  current.dispose()
  expect(resolveAnchor(surface, value)).toBeUndefined()
})
