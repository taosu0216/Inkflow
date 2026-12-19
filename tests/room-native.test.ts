import { expect, it } from 'vitest'
import * as Y from 'yjs'
import * as sync from 'y-protocols/sync'
import * as encoding from 'lib0/encoding'
import type { Project } from '../src/domain'
import { nativeState, replaceNative, syncUpdate } from '../src/room/native'

function project(doc: Y.Doc, kind: 'document' | 'board'): Project {
  const update = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')
  return { title: 'test', kind, files: { [kind + '.json']: JSON.stringify({ version: 1, update }) } }
}

function encode(doc: Y.Doc) {
  const packet = encoding.createEncoder()
  encoding.writeVarUint(packet, 0)
  sync.writeUpdate(packet, Y.encodeStateAsUpdate(doc))
  return encoding.toUint8Array(packet)
}

it.each(['document', 'board'] as const)('persists concurrent %s edits and ignores replayed updates', kind => {
  const original = project(new Y.Doc(), kind)
  const a = new Y.Doc(), b = new Y.Doc()
  a.getMap('items').set('one', 1)
  b.getMap('items').set('two', 2)
  const first = syncUpdate(original, encode(a)).draft!
  const second = syncUpdate(first, encode(b)).draft!
  expect(nativeState(second)!.doc.getMap('items').toJSON()).toEqual({ one: 1, two: 2 })
  expect(syncUpdate(second, encode(a)).draft).toBeUndefined()
  const restored = replaceNative(first)
  expect(nativeState(restored)!.epoch).not.toBe(nativeState(first)!.epoch)
  expect(nativeState(restored)!.doc.getMap('items').toJSON()).toEqual({ one: 1 })
})

it('preserves synchronization identity across renames and rejects malformed native state', () => {
  const source = replaceNative(project(new Y.Doc(), 'document'))
  const renamed = replaceNative({ ...source, title: 'changed' }, source)
  expect(nativeState(renamed)!.epoch).toBe(nativeState(source)!.epoch)
  expect(() => nativeState({ ...source, files: { 'document.json': '{"version":1,"update":"bad"}' } })).toThrow()
})
