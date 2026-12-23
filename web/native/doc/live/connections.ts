import { useEffect, useState } from 'react'
import type { Room } from '../../../../sdk/client'
import { readiness } from '../../../../src/live'
import type { Role } from '../../../../src/platform'
import type { Provider } from '../../../ConnectionOAuth'
import { workspaceApi as api, type Space, type WorkspaceInfo } from '../../../workspace-api'

export type Audience = 'personal' | 'team' | 'public'
export type Operation = {
  id: string; name: string; description: string; method: string; inputs: Record<string, string | string[]>
  workspace: string | null; owned: boolean; host?: string; oauth?: string; reads?: boolean
  /** For an operation of a connected account: that account, its service, a readable name and what may be left out. */
  account?: string; from?: string; brand?: string; tool?: string; title?: string; optional?: string[]; writes?: boolean; featured?: boolean; note?: string
  /** Whether it may sit in a document and run by itself. */
  live: 'yes' | 'confirm' | 'never'
  /** The service this operation reaches, for grouping. */
  service: string
  /** Who this work already lets use it. */
  linked?: Audience
}
export type Catalog = { operations: Operation[]; providers: Provider[]; space?: Space; role?: Role }

type Listed = Omit<Operation, 'live' | 'service' | 'linked'>
type Links = { links: { connection: string; audience: Audience }[]; workspace?: string; role?: Role }

async function load(room: Room): Promise<Catalog> {
  const info = await api<Links>('rooms/' + room.id + '/links', 'GET', undefined, room)
  const [{ connections, providers = [] }, session] = await Promise.all([
    api<{ connections: Listed[]; providers?: Provider[] }>('connections' + (info.workspace ? '?workspace=' + info.workspace : '')),
    info.workspace ? api<WorkspaceInfo>('session') : undefined,
  ])
  const operations = connections.map(item => ({
    // One event needs its number, which only an assistant can look up.
    ...item, live: item.writes || item.brand === 'googlecalendar' && item.tool === 'get_event' ? 'never' as const : readiness(item.method, item.reads),
    service: item.from ?? providers.find(provider => provider.id === item.oauth)?.label ?? item.host ?? item.name.split('.')[0],
    linked: info.links.find(link => link.connection === item.id)?.audience,
  }))
  return { operations, providers, role: info.role, space: session?.workspaces.find(space => space.id === info.workspace) }
}

const recent = new Map<string, { at: number; value: Promise<Catalog> }>()
export const forgetConnections = () => recent.clear()

/** Operations this work can use. A menu opens often, so answers are kept for half a minute. */
export function loadCatalog(room: Room, fresh = false) {
  const known = recent.get(room.id)
  if (known && !fresh && Date.now() - known.at < 30_000) return known.value
  const value = load(room)
  recent.set(room.id, { at: Date.now(), value })
  // A failure is not an answer worth keeping.
  value.catch(() => recent.delete(room.id))
  return value
}

/** Empty for people who may not use any, so a menu can simply list what comes back. */
export async function listConnections(room?: Room): Promise<Operation[]> {
  if (!room) return []
  try { return (await loadCatalog(room)).operations.filter(item => item.live !== 'never') } catch { return [] }
}

export function useConnections(room?: Room) {
  const [operations, list] = useState<Operation[]>([])
  useEffect(() => {
    if (!room) return
    let current = true
    void listConnections(room).then(found => { if (current) list(found) })
    return () => { current = false }
  }, [room?.id, room?.key])
  return operations
}
