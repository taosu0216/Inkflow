import { afterEach, describe, expect, it, vi } from 'vitest'
import { InkflowClient } from '../sdk/client'
import type { Project } from '../src/domain'
import { createRoom } from '../web/shell/api'
import { reconcile } from '../web/shell/reconcile'

const project: Project = { title: '草稿', kind: 'html', files: {'index.html': 'current'} }
const remote = { ...project, title: '另一位作者的版本' }
const initial = { draft: project, revision: 4, dirty: true, conflict: false }
const incoming = { revision: 5, draft: remote, published: project }
const client = new InkflowClient('https://example.org')
afterEach(() => vi.unstubAllGlobals())

describe('shared draft updates', () => {
  it('keeps edits made while a requested reload is in flight and reports the conflict', () => {
    const local = { ...initial, draft: { ...project, title: '继续修改' } }
    expect(reconcile(local, incoming, project)).toMatchObject({ ...local, conflict: true })
    expect(reconcile(local, incoming, local.draft)).toMatchObject({
      draft: remote, revision: 5, dirty: false, conflict: false,
    })
  })

  it('accepts remote saves in a clean editor but ignores late reads and publication-only updates', () => {
    const clean = { ...initial, dirty: false }
    expect(reconcile(clean, incoming)).toMatchObject({ draft: remote, revision: 5 })
    expect(reconcile(clean, { ...incoming, revision: 3 })).toBe(clean)
    expect(reconcile(initial, { ...incoming, revision: 4 })).toBe(initial)
  })
})

describe('room access in the browser', () => {
  it('requests a personal space before creation and does not create anything on denial', async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 }))
    vi.stubGlobal('fetch', request)
    await expect(createRoom(client, project, '')).rejects.toMatchObject({ status: 403 })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('/api/session', expect.objectContaining({
      method: 'POST', credentials: 'same-origin',
    }))
  })

  it('uses an explicit author grant without opening a second account', async () => {
    const create = vi.spyOn(client, 'create').mockResolvedValueOnce({ id: 'a', key: 'b', revision: 1 })
    try {
      const request = vi.fn()
      vi.stubGlobal('fetch', request)
      await createRoom(client, project, 'personal')
      expect(request).not.toHaveBeenCalled()
      expect(create).toHaveBeenCalledWith(project, 'personal')
    } finally {
      create.mockRestore()
    }
  })

  it('reads room invitations using either membership or a grant, without exposing the key in URLs', async () => {
    const request = vi.fn(async (_url: string, _args: RequestInit) => Response.json([]))
    vi.stubGlobal('fetch', request)
    for (const key of ['', 'temporary']) {
      await client.invites({ id: 'xyz', key })
    }
    const [[url, member], [, guest]] = request.mock.calls
    expect(url).toEqual('https://example.org/api/rooms/xyz/invite')
    expect(member.credentials).toBe('same-origin')
    expect(new Headers(member.headers).has('authorization')).toBe(false)
    expect(new Headers(guest.headers).get('authorization')).toBe('Bearer temporary')
  })
})
