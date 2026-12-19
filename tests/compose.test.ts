import { beforeAll, describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { createWorkspace, InkflowClient, composeNative, describeNative } from '../sdk/public.ts'
import { openNative, saveNative } from '../src/native.ts'
import { documentBlocks, readShapes } from '../web/native/model'

const origin = process.env.ROOM_TEST_URL
const trip = {
  kind: 'document', title: '行程',
  blocks: [
    { type: 'heading', level: 1, text: '出发' },
    { type: 'task', text: '带雨伞', checked: false },
    { type: 'embed', html: '<button>参加</button>', height: 120 },
  ],
  manifest: { collections: { notes: 'private' } },
  files: { 'weekend.txt': '周末' },
}

describe.skipIf(!origin)('authoring native projects over HTTP', () => {
  let client: InkflowClient
  let projectId: string

  beforeAll(async () => {
    const workspace = await createWorkspace(origin!, '文档测试')
    client = workspace.client
    projectId = workspace.projectId
  }, 30000)

  it('saves exactly one concurrent revision in the chosen project and keeps the published copy', async () => {
    const room = await client.compose(trip, projectId)
    expect((await client.rooms(projectId)).rooms).toContainEqual(expect.objectContaining({ id: room.id, projectId }))
    const { revision, composition } = await client.composition(room)
    expect(composition).toEqual(trip)
    await client.publish(room, revision)
    try {
      const writes = await Promise.allSettled(['周六', '周日'].map(title =>
        client.replaceComposition(room, { ...trip, title }, revision)))
      expect(writes.filter(w => w.status === 'fulfilled')).toHaveLength(1)
      expect(writes.find(w => w.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
      const current = await client.read(room)
      expect(current.revision).toBe(revision + 1)
      expect(['周六', '周日']).toContain(current.draft.title)
      expect(describeNative(current.draft)).toEqual({ ...trip, title: current.draft.title })
      expect(describeNative(await client.loadPublished(room.id))).toEqual(trip)
    } finally {
      await client.unpublish(room, (await client.read(room)).revision)
    }
  }, 60000)

  it('lets an author move a note by ID while retaining the connected arrow and rejects unauthorised writes', async () => {
    const drawing = {
      kind: 'board', title: '路线',
      shapes: [
        { type: 'note', id: 'start', x: 0, y: 0, text: '出发' },
        { type: 'ellipse', id: 'end', x: 300, y: 0, text: '终点' },
        { type: 'arrow', id: 'link', from: 'start', to: 'end' },
      ],
    }
    const room = await client.compose(drawing)
    const other = new InkflowClient(origin!)
    await expect(other.composition(room)).rejects.toMatchObject({ status: 403 })
    await expect(other.replaceComposition(room, drawing, room.revision)).rejects.toMatchObject({ status: 403 })
    await expect(client.replaceComposition(room, trip, room.revision)).rejects.toMatchObject({ status: 400 })
    const { revision, composition } = await client.composition(room)
    const board = composition as typeof drawing
    board.shapes.find(shape => shape.id === 'start')!.x = 120
    await client.replaceComposition(room, board, revision)
    const actual = readShapes(openNative((await client.read(room)).draft))
    expect(actual).toMatchObject(board.shapes)
  }, 45000)

  it('allows native content larger than a regular source upload and refuses a malformed replacement', async () => {
    const text = '雨'.repeat(50000)
    const large = { ...trip, blocks: [{ type: 'paragraph', text }] }
    const room = await client.compose(large)
    const { revision } = await client.replaceComposition(room, { ...large, title: '改名' }, room.revision)
    const invalid = { ...trip, blocks: [{ type: 'embed', html: '' }] }
    await expect(client.compose(invalid)).rejects.toMatchObject({ status: 400 })
    await expect(client.replaceComposition(room, invalid, revision)).rejects.toMatchObject({ status: 400 })
    const current = await client.read(room)
    expect(current.revision).toBe(revision)
    expect(documentBlocks(current.draft)[0].content?.[0].text).toBe(text)
  }, 45000)

  it('does not overwrite a newer editor format even with the current revision', async () => {
    const draft = composeNative(trip)
    const doc = openNative(draft)
    doc.getXmlFragment('default').push([new Y.XmlElement('futureWidget')])
    const room = await client.create(saveNative(draft, doc))
    await expect(client.composition(room)).rejects.toMatchObject({ status: 422 })
    await expect(client.replaceComposition(room, trip, room.revision)).rejects.toMatchObject({ status: 422 })
    const untouched = await client.read(room)
    expect(untouched.revision).toBe(room.revision)
    expect(documentBlocks(untouched.draft).at(-1)?.type).toBe('futureWidget')
  }, 45000)
})
