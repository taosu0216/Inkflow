import { isDeepStrictEqual } from 'node:util'
import { blockRuns } from '../src/changes.ts'
import { composeNative, describeNative } from './native.ts'

type Fields = Record<string, any>
function blockChanges(before: unknown[], after: unknown[]) {
  // Working from the end keeps every earlier index valid.
  return blockRuns(before, after).map((run): Fields => ({ op: 'splice', index: run.index, deleteCount: run.before.length, blocks: run.after })).reverse()
}

function shapeChanges(before: Fields[], after: Fields[]) {
  const old = new Map(before.map(shape => [shape.id, shape])), kept = new Set(after.map(shape => shape.id))
  const changes: Fields[] = before.filter(shape => !kept.has(shape.id)).map(shape => ({ op: 'remove', id: shape.id }))
  for (const shape of after) {
    const prior = old.get(shape.id)
    if (!prior) changes.push({ op: 'add', shape })
    else if (prior.type !== shape.type || Object.keys(prior).some(key => !(key in shape))) {
      changes.push({ op: 'remove', id: shape.id }, { op: 'add', shape })
    } else {
      const edited = Object.entries(shape).filter(([key, value]) => !isDeepStrictEqual(value, prior[key]))
      if (edited.length) changes.push({ op: 'update', id: shape.id, changes: Object.fromEntries(edited) })
    }
  }
  return changes
}

/** The smallest batch that turns the saved work into the local file. Undefined means only a full replacement can. */
export function compositionChanges(saved: unknown, local: unknown): Fields[] | undefined {
  const { blocks, shapes, ...before } = saved as Fields
  const { blocks: nextBlocks, shapes: nextShapes, ...after } = describeNative(composeNative(local)) as Fields
  if (!isDeepStrictEqual(before, after)) return
  const changes = before.kind === 'document' ? blockChanges(blocks, nextBlocks) : shapeChanges(shapes, nextShapes)
  return changes.length <= 64 ? changes : undefined
}
