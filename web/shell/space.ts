import { useCallback, useEffect, useRef, useState } from 'react'
import type { RoomSummary } from '../../src/platform'
import { workspaceApi as api, type WorkspaceInfo } from '../workspace-api'
import { readPreference, rememberDestination, writePreference } from './api'
import { changed } from './trash'

export type Notice = { room: string; title: string; excerpt: string; author: string; created: number; seen: number }
/** On their way out. A list fetched meanwhile may still hold them. */
const leaving = new Set<string>()
/** `read` names the work that was on screen when this was fetched. */
type List = { space: string; rooms: RoomSummary[]; read?: string }

const spaceOf = (info: WorkspaceInfo, project: string) => info.workspaces.find(space => space.projects.some(item => item.id === project))
const works = async (query: string) => (await api<{ rooms: RoomSummary[] }>('rooms?' + query)).rooms
function unfolded(): Record<string, boolean> {
  try { return JSON.parse(readPreference('projects')) || {} } catch { return {} }
}

/** The one named goes in front of `before`, or last when that is null or not there. */
function moved<T extends { id: string }>(items: T[], item: T, before: string | null) {
  const rest = items.filter(other => other.id !== item.id), at = rest.findIndex(other => other.id === before)
  rest.splice(at < 0 ? rest.length : at, 0, item)
  return rest
}

/** The directory of a space: its projects and the works in them. Only someone with an account has one, and looking must not make one. */
export function useDirectory(roomId: string | undefined) {
  const [info, know] = useState<WorkspaceInfo | null>()
  const [list, show] = useState<List>()
  const [notices, notify] = useState<Notice[]>([])
  const [open, unfold] = useState(unfolded)
  const [error, report] = useState('')
  const wanted = useRef(roomId), picked = useRef<string>(undefined), asked = useRef(0), shown = useRef<string>(undefined)
  wanted.current = roomId

  const load = useCallback(async () => {
    const mine = ++asked.current, room = wanted.current
    try {
      const next = await api<WorkspaceInfo>('session')
      if (mine !== asked.current) return
      know(next)
      // Opening a work is reading what was said about it.
      if (room) await api('mentions/' + room, 'POST', {}).catch(() => {})
      const named = api<{ mentions: Notice[] }>('mentions')
      let space = next.workspaces.find(item => item.id === picked.current), rooms: RoomSummary[] | undefined
      // The list follows the work on screen into its space, until another space is chosen.
      if (!space && room) {
        const beside = await works('beside=' + room)
        const here = beside.find(item => item.id === room)
        if (here && (space = spaceOf(next, here.projectId))) rooms = beside
      }
      // A work of nobody's here leaves the list where it is.
      space ??= next.workspaces.find(item => item.id === shown.current) ?? spaceOf(next, next.activeProject) ?? next.workspaces[0]
      if (!space) return
      rooms ??= await works('workspace=' + space.id)
      const { mentions } = await named
      if (mine !== asked.current) return
      notify(mentions)
      const found: List = { space: shown.current = space.id, rooms, read: room }
      // The same list again is not drawn again.
      show(old => JSON.stringify(old) === JSON.stringify(found) ? old : found)
    } catch { know(old => old ?? null) }
  }, [])

  useEffect(() => { picked.current = undefined; report(''); void load() }, [roomId])
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', again)
    window.addEventListener('inkflow:space', again)
    return () => { document.removeEventListener('visibilitychange', again); window.removeEventListener('inkflow:space', again) }
  }, [load])

  const space = info?.workspaces.find(item => item.id === list?.space) ?? (info ? spaceOf(info, info.activeProject) : undefined)
  const [, redraw] = useState(0)
  const rooms = list?.rooms.filter(room => !leaving.has(room.id))
  const pinned = (rooms ?? []).filter(room => room.pin).sort((a, b) => a.pin! < b.pin! ? -1 : 1)
  const here = rooms?.find(item => item.id === roomId)
  // New works go where the work on screen is.
  const project = [here?.projectId, info?.activeProject].find(id => space?.projects.some(item => item.id === id)) ?? space?.projects[0]?.id

  const fold = useCallback((id: string, next: boolean) => unfold(old => {
    if (old[id] === next) return old
    const all = { ...old, [id]: next }
    writePreference('projects', JSON.stringify(all))
    return all
  }), [])
  // The project of the work on screen opens. One closed by hand stays closed until a work in it is opened again.
  const arrived = useRef(false)
  useEffect(() => {
    if (!here) return
    const first = !arrived.current
    arrived.current = true
    if (!first || open[here.projectId] === undefined) fold(here.projectId, true)
  }, [roomId, here?.projectId])
  useEffect(() => { if (roomId && here) rememberDestination(roomId, here.projectId) }, [roomId, here?.projectId])

  const change = (id: string, values: Partial<RoomSummary>) => show(old => {
    const item = old?.rooms.find(room => room.id === id)
    if (!old || !item || Object.entries(values).every(([key, value]) => item[key as keyof RoomSummary] === value)) return old
    return { ...old, rooms: old.rooms.map(room => room === item ? { ...item, ...values } : room) }
  })
  /** Changes to the space itself. Everything that shows it hears of them. */
  async function apply(task: () => Promise<unknown>) {
    report('')
    try { await task() } catch (error) { report((error as Error).message) }
    changed()
  }
  /** Gone from the list at once. `away` leaves the work first, when it is the one on screen. */
  async function remove(id: string, away?: () => Promise<unknown>) {
    leaving.add(id)
    redraw(n => n + 1)
    let done = true
    await apply(async () => {
      try {
        await away?.()
        await api('rooms/' + id, 'DELETE')
        asked.current++
        show(old => old && { ...old, rooms: old.rooms.filter(room => room.id !== id) })
      } catch (error) {
        done = false
        throw error
      } finally {
        leaving.delete(id)
        redraw(n => n + 1)
      }
    })
    return done
  }
  /** Pins it, or with `before` moves it among the pins. */
  async function pin(id: string, before?: string | null) {
    const item = list?.rooms.find(room => room.id === id)
    if (!list || !item) return
    asked.current++
    const order = before === undefined && item.pin ? pinned : moved(pinned, item, before ?? null)
    const keys = new Map(order.map((room, index) => [room.id, String(index).padStart(6, '0')]))
    show({ ...list, rooms: list.rooms.map(room => keys.has(room.id) ? { ...room, pin: keys.get(room.id) } : room) })
    await apply(() => api('pins/' + id, 'PUT', { before }))
  }
  async function unpin(id: string) {
    asked.current++
    change(id, { pin: null })
    await apply(() => api('pins/' + id, 'DELETE'))
  }
  /** To a place in a project: in front of `before`, at the end when it is null, at the top when nothing is said. */
  async function move(id: string, to: string, before?: string | null) {
    const item = list?.rooms.find(room => room.id === id)
    if (!list || !item) return
    const next = before === undefined ? list.rooms.find(room => room.projectId === to && room.id !== id)?.id ?? null : before
    const rooms = moved(list.rooms, { ...item, projectId: to }, next)
    const order = (all: RoomSummary[]) => all.filter(room => room.projectId === to).map(room => room.id).join()
    if (item.projectId === to && order(rooms) === order(list.rooms)) return
    // A list fetched before the move would put the row back.
    asked.current++
    show({ ...list, rooms })
    await apply(() => api('rooms/' + id + '/project', 'PUT', { project: to, before }).catch(error => { show(list); throw error }))
  }
  async function orderProject(id: string, before: string | null) {
    const at = info?.workspaces.find(space => space.projects.some(item => item.id === id))
    const item = at?.projects.find(project => project.id === id)
    if (!info || !at || !item) return
    asked.current++
    know({ ...info, workspaces: info.workspaces.map(space => space === at ? { ...space, projects: moved(space.projects, item, before) } : space) })
    await apply(() => api('projects/' + id + '/position', 'PUT', { before }).catch(error => { know(info); throw error }))
  }
  async function pick(id: string) {
    const first = info?.workspaces.find(item => item.id === id)?.projects[0]?.id
    picked.current = id
    show(undefined)
    if (first) await api('session', 'PATCH', { activeProject: first }).catch(() => {})
    await load()
  }

  return {
    info, space, list: list && { ...list, rooms: rooms! }, pinned, here, project, notices, error, open, fold, change, move, orderProject, remove, pin, unpin, pick,
    addProject: (name: string) => apply(async () => fold((await api<{ id: string }>('projects', 'POST', { name, workspace: space!.id })).id, true)),
    renameProject: (id: string, name: string) => apply(() => api('projects/' + id, 'PATCH', { name })),
    removeProject: (id: string) => apply(() => api('projects/' + id, 'DELETE')),
    addSpace: async (name: string) => {
      const made = await api<{ id: string }>('workspaces', 'POST', { name })
      await load()
      await pick(made.id)
    },
  }
}
export type Directory = ReturnType<typeof useDirectory>
