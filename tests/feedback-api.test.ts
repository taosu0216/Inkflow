import { describe, expect, it } from 'vitest'
import type { Feedback, FeedbackRound } from '../src/feedback'

const origin = process.env.ROOM_TEST_URL
const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), char => char.charCodeAt(0))

function call(path: string, method = 'GET', key?: string, body?: unknown) {
  const headers = new Headers(key ? { Authorization: 'Bearer ' + key } : {})
  if (body && !(body instanceof Uint8Array)) headers.set('Content-Type', 'application/json')
  return fetch(new URL(path, origin), { method, headers, body: body instanceof Uint8Array ? body as Uint8Array<ArrayBuffer> : body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) })
}

async function setup() {
  const { composeNative } = await import('../src/native')
  const draft = composeNative({ kind: 'document', title: '评审', blocks: [{ type: 'gallery', id: 'layout', question: '选哪个？', options: [{ id: 'a', label: '甲', text: '甲' }, { id: 'b', label: '乙', text: '乙' }] }] })
  const { id, key } = await (await call('/api/rooms', 'POST', process.env.ROOM_CREATE_KEY, draft)).json() as { id: string; key: string }
  const invite = async (access: string) => (await (await call('/api/rooms/' + id + '/invite', 'POST', key, { access })).json() as { key: string }).key
  return { id, key, room: '/api/rooms/' + id, comment: await invite('comment'), read: await invite('read') }
}

describe.skipIf(!origin)('decisions on a running Worker', () => {
  it('lets a commenter decide and submit, and lets the agent receive the round once', async () => {
    const { room, key, comment, read, id } = await setup()
    const pick = { target: 'layout', kind: 'pick', value: 'b', note: '标签更顺手', author: '小林' }
    expect((await call(room + '/feedback', 'PUT', read, pick)).status).toBe(403)
    expect((await call(room + '/feedback', 'PUT', undefined, pick)).status).toBe(403)
    expect((await call('/api/p/' + id + '/feedback')).status).toBe(404)
    expect((await call(room + '/feedback', 'POST', comment, {})).status).toBe(400)
    expect((await call(room + '/feedback', 'PUT', comment, pick)).ok).toBe(true)
    const sent = await (await call(room + '/feedback', 'POST', comment, { note: '就这样' })).json() as FeedbackRound
    expect(sent).toMatchObject({ number: 1, note: '就这样', entries: [{ target: 'layout', value: 'b', author: '小林' }] })
    expect((await call(room + '/feedback', 'POST', comment, {})).status).toBe(400)

    expect((await call(room + '/feedback/1', 'DELETE', comment)).ok).toBe(true)
    let state = await (await call(room + '/feedback', 'GET', comment)).json() as Feedback
    expect(state.entries[0].round).toBeUndefined()
    expect((await call(room + '/feedback', 'POST', comment, {})).ok).toBe(true)
    expect((await call(room + '/feedback/2', 'PATCH', comment, { received: true })).status).toBe(403)
    expect((await call(room + '/feedback/2', 'PATCH', key, { received: true })).ok).toBe(true)
    expect((await call(room + '/feedback/2', 'DELETE', comment)).status).toBe(409)

    await call(room + '/feedback', 'PUT', comment, { ...pick, value: 'a' })
    state = await (await call(room + '/feedback', 'GET', key)).json() as Feedback
    expect(state.entries).toMatchObject([{ value: 'a' }])
    expect(state.entries[0].round).toBeUndefined()
    expect(state.rounds.map(round => [round.number, !!round.withdrawnAt, !!round.receivedAt, round.entries[0].value])).toEqual([[1, true, false, 'b'], [2, false, true, 'b']])
  }, 30000)

  it('shows a picture to readers only while the published version uses it', async () => {
    const { room, id, key, comment } = await setup()
    expect((await call(room + '/assets', 'POST', comment, png)).status).toBe(403)
    // An SVG can run scripts, so it is stored as text and is never a picture.
    const svg = await (await call(room + '/assets', 'POST', key, new TextEncoder().encode('<svg/>'))).json() as { src: string }
    expect(svg.src).toMatch(/\.txt$/)
    const { src } = await (await call(room + '/assets', 'POST', key, png)).json() as { src: string }
    const address = '/assets/' + src.slice(6).replace('.', '-')
    const seen = await call(room + address, 'GET', comment)
    expect([seen.status, seen.headers.get('Content-Type')]).toEqual([200, 'image/png'])
    expect(new Uint8Array(await seen.arrayBuffer())).toEqual(png)
    expect((await call(room + address)).status).toBe(403)
    await call(room + '/publish', 'POST', key, { revision: 1 })
    expect((await call('/api/p/' + id + address)).status).toBe(404)
    expect((await call(room + '/composition', 'PATCH', key, { revision: 1, changes: [{ op: 'splice', index: 1, deleteCount: 0, blocks: [{ type: 'image', src, alt: '点' }] }] })).ok).toBe(true)
    expect((await call('/api/p/' + id + address)).status).toBe(404)
    await call(room + '/publish', 'POST', key, { revision: 2 })
    expect((await call('/api/p/' + id + address)).status).toBe(200)
  }, 30000)
})
