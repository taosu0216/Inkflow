import type { Project } from '../domain'

export type HistoryEntry = {
  revision: number
  label?: string
  title: string
  kind: Project['kind']
  createdAt: string
  actor: string
  published: boolean
  restoredFrom: number | null
}

export type RoomComment = {
  id: string
  author: string
  text: string
  anchor?: string
  parentId: string | null
  resolved: boolean
  mentions: string[]
  createdAt: string
  revision: number
  /** Written by an agent rather than by a person. */
  agent?: true
}

export type LiveEvent = {
  event: 'presence' | 'save' | 'publish' | 'restore' | 'comment' | 'history' | 'feedback'
  /** Only a collaboration update changed this revision. Title and access did not change. */
  incremental?: true
  peers: number
  names: string[]
  revision: number
  published: boolean
  publishedRevision?: number | null
  comment?: RoomComment
  /** The agent whose request caused this event. */
  by?: string
}
