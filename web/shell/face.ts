import { createContext, useSyncExternalStore } from 'react'
import type { Project } from '../../src/domain'
import type { RoomSummary } from '../../src/platform'
import type { Action, Row, useSidebar } from './Sidebar'

/** What the work on screen puts into the list beside it. */
export type Face = {
  room?: { id: string; key: string }
  title: string
  kind: RoomSummary['kind']
  /** Not read yet, so the list knows its name and kind better. */
  unread?: boolean
  status?: string
  rows: Row[]
  actions: Action[]
  /** What the buttons over the work do, for the command panel. */
  commands?: Action[]
  rename?: (title: string) => void
  active?: string
  presenting?: boolean
  /** It has a public link. */
  published?: boolean
  /** What a panel about the space needs in order to link something to the open work. */
  work?: { room?: { id: string; key: string }; project: Project; change: (project: Project) => void }
  /** Opens templates and drafts. Only a work that could be read has somewhere to show them. */
  create?: () => void
  settings: () => void
  /** Takes the name on this person's account. Missing until the work itself is open. */
  known?: (name: string) => void
}

export const SideContext = createContext<ReturnType<typeof useSidebar>>(null!)

/** Typing changes the work many times a second and the list not at all, so it hears only of what differs. */
const drawn = ({ room, title, kind, status, rows, actions, commands, rename, create, active, presenting, published, work }: Face) =>
  JSON.stringify([room?.id, title, kind, status, active, !!rename, !!create, presenting, published, work?.room?.id, work?.project.files['inkflow.json'], rows.map(({ run, icon, ...row }) => row), actions.map(item => item.label), commands?.map(item => item.label)])

let latest: Face | undefined, shown: Face | undefined
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export function report(face: Face) {
  latest = face
  if (shown && drawn(shown) === drawn(face)) return
  shown = face
  listeners.forEach(listener => listener())
}
/** The buttons in the list outlive the drawing they came from, so each one asks for the latest work to do. */
export const latestFace = () => latest
export const useFace = () => useSyncExternalStore(subscribe, () => shown)
export const usePresenting = () => useSyncExternalStore(subscribe, () => !!shown?.presenting)
