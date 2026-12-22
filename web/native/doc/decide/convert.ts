import type { Node, Schema } from '@tiptap/pm/model'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { readBlocks, writeBlocks } from '../../../../src/native.ts'
import type { ReviewBlock } from '../../../../src/review.ts'

/* One reader and one writer serve the room, the agent and this page, so all three see the same block. */

const read = new WeakMap<Node, ReviewBlock>()
/** A comparison or a check on the page, as the block everyone else reads. */
export function blockOf<T extends ReviewBlock>(node: Node): T {
  let found = read.get(node)
  if (!found) {
    const fragment = new Y.Doc().getXmlFragment('default')
    prosemirrorJSONToYXmlFragment(node.type.schema, { type: 'doc', content: [node.toJSON()] }, fragment)
    found = readBlocks(fragment.toArray())[0] as unknown as ReviewBlock
    read.set(node, found)
  }
  return found as T
}

/** The other way, for blocks an earlier version stored as one value. */
export function nodeOf(schema: Schema, block: object) {
  const doc = new Y.Doc(), fragment = doc.getXmlFragment('default')
  fragment.insert(0, writeBlocks([block]))
  return schema.nodeFromJSON(yXmlFragmentToProsemirrorJSON(fragment).content[0])
}
