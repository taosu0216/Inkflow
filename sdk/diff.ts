import { isDeepStrictEqual } from 'node:util'
import { composeNative, describeNative } from './native.ts'

type Fields = Record<string, any>
// An author rarely writes choice IDs. A generated one must not make an untouched paragraph look edited.
const plain = (value: unknown) => JSON.stringify(value, (key, item) => key === 'choice' ? { ...item, id: undefined } : item)

function blockChanges(before: unknown[], after: unknown[]) {
  const from = before.map(plain), to = after.map(plain)
  const width = to.length + 1, common = new Uint32Array((from.length + 1) * width)
  for (let i = from.length - 1; i >= 0; i--) for (let j = to.length - 1; j >= 0; j--) {
    common[i * width + j] = from[i] === to[j] ? common[(i + 1) * width + j + 1] + 1
      : Math.max(common[(i + 1) * width + j], common[i * width + j + 1])
  }
  const changes: Fields[] = []
  for (let i = 0, j = 0; i < from.length || j < to.length;) {
    if (i < from.length && j < to.length && from[i] === to[j]) { i++; j++; continue }
    const index = i, start = j
    while (i < from.length || j < to.length) {
      if (i < from.length && j < to.length && from[i] === to[j]) break
      if (j === to.length || i < from.length && common[(i + 1) * width + j] >= common[i * width + j + 1]) i++
      else j++
    }
    changes.push({ op: 'splice', index, deleteCount: i - index, blocks: after.slice(start, j) })
  }
  // Working from the end keeps every earlier index valid.
  return changes.reverse()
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
