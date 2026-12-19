import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBridge } from '../web/preview/bridge'

const access = { collections: { entries: 'public' as const }, connections: ['lookup'] }
afterEach(() => vi.unstubAllGlobals())

describe('sandbox capabilities', () => {
  it('isolates preview data between mounts, notifies subscribers and stops on unsubscribe', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const changes = vi.fn()
    const { run } = createBridge(access, undefined, changes)
    await run('subscribe', ['entries'])
    const rows = await run('put', ['entries', 'first', { text: 'hello' }])
    expect(rows).toMatchObject([{ key: 'first', value: { text: 'hello' }, mine: true }])
    expect(changes).toHaveBeenCalledWith('entries')
    expect(await run('list', ['entries'])).toEqual(rows)
    const other = createBridge(access, undefined, changes)
    expect(await other.run('list', ['entries'])).toEqual([])
    await run('unsubscribe', ['entries'])
    expect(await run('remove', ['entries', 'first'])).toEqual([])
    expect(changes).toHaveBeenCalledTimes(1)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('rejects unknown methods, undeclared collections and unlisted connectors before touching the network', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { run } = createBridge(access, 'page', vi.fn())
    await expect(run('call', ['other', {}])).rejects.toThrow()
    await expect(run('list', ['constructor'])).rejects.toThrow()
    await expect(run('put', ['other', 'id', {}])).rejects.toThrow()
    await expect(run('forward', ['entries'])).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('routes named calls through the appropriate host endpoint without sending a viewer', async () => {
    const fetch = vi.fn(async () => Response.json({ result: 2 }))
    vi.stubGlobal('fetch', fetch)
    for (const room of [undefined, 'one']) {
      const { run } = createBridge(access, room, vi.fn())
      expect(await run('call', ['lookup', { a: 1 }])).toEqual({ result: 2 })
      expect(fetch).toHaveBeenLastCalledWith(room ? '/api/p/one/invoke' : '/api/preview/invoke', expect.objectContaining({
        credentials: 'omit', body: JSON.stringify({ name: 'lookup', input: { a: 1 } }),
      }))
    }
  })

  it('scopes anonymous viewers to a publication and forwards only row fields', async () => {
    const storage = new Map<string, string>()
    const row = { id: 'one', key: 'k', value: 3, version: 1, mine: true }
    const fetch = vi.fn(async (_url: string, _options: RequestInit) => Response.json([{ ...row, viewer: 'private' }]))
    vi.stubGlobal('localStorage', { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) })
    vi.stubGlobal('fetch', fetch)
    for (const page of ['one', 'one', 'two']) {
      const { run } = createBridge(access, page, vi.fn())
      expect(await run('list', ['entries'])).toEqual([row])
    }
    const [first, next, other] = fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body)))
    expect(first).toEqual({ viewer: expect.any(String), command: { op: 'list', collection: 'entries' } })
    expect(next.viewer).toBe(first.viewer)
    expect(other.viewer).not.toBe(first.viewer)
  })
})

it('connects only for active subscriptions, refetches after reconnect and stops retrying on teardown', async () => {
  vi.useFakeTimers()
  try {
    class Connection {
      static opened: Connection[] = []
      onopen?: () => void
      onmessage?: (event: { data: string }) => void
      onclose?: () => void
      close = vi.fn()
      constructor() { Connection.opened.push(this) }
    }
    vi.stubGlobal('location', { origin: 'https://example.test' })
    vi.stubGlobal('WebSocket', Connection)
    const changed = vi.fn()
    const { run, close } = createBridge(access, 'page', changed)
    expect(Connection.opened).toHaveLength(0)
    await run('subscribe', ['entries'])
    const first = Connection.opened[0]
    first.onopen!()
    first.onmessage!({ data: '{"collection":"other"}' })
    first.onmessage!({ data: '{"collection":"entries"}' })
    expect(changed.mock.calls).toEqual([['entries'], ['entries']])
    first.onclose!()
    await vi.advanceTimersByTimeAsync(31000)
    expect(Connection.opened).toHaveLength(2)
    const second = Connection.opened[1]
    second.onopen!()
    expect(changed).toHaveBeenCalledTimes(3)
    await run('unsubscribe', ['entries'])
    expect(second.close).toHaveBeenCalledOnce()
    await run('subscribe', ['entries'])
    Connection.opened[2].onclose!()
    close()
    await vi.advanceTimersByTimeAsync(31000)
    expect(Connection.opened).toHaveLength(3)
  } finally { vi.useRealTimers() }
})

it('forwards optimistic versions and exposes a stable conflict code without publishing an update', async () => {
  const changed = vi.fn()
  const fetch = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ error: 'conflict' }, { status: 409 }))
  vi.stubGlobal('fetch', fetch)
  const { run } = createBridge(access, 'page', changed)
  await expect(run('put', ['entries', 'item', { n: 2 }, 5])).rejects.toMatchObject({ code: 'conflict' })
  await expect(run('remove', ['entries', 'item', 6])).rejects.toMatchObject({ code: 'conflict' })
  expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body)).command)).toEqual([
    { op: 'put', collection: 'entries', key: 'item', value: { n: 2 }, ifVersion: 5 },
    { op: 'remove', collection: 'entries', key: 'item', ifVersion: 6 },
  ])
  expect(changed).not.toHaveBeenCalled()
})
