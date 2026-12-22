import type { Manifest, Project } from './domain'

export type Statement = [string, ...(string|number|null)[]]
export interface Database {
  one<T>(...sql: Statement): Promise<T|null>
  all<T>(...sql: Statement): Promise<T[]>
  run(...sql: Statement): Promise<number>
  batch(commands: Statement[]): Promise<void>
}
export interface RoomProvider {
  dispatch(id: string, operation: string, request: Request): Promise<Response>
}
export interface BlobStore {
  get(key: string): Promise<Uint8Array<ArrayBuffer>|null>
  /** Reads without holding the file in memory, all of it or one range. */
  open(key: string, range?: { offset: number; length: number }): Promise<ReadableStream<Uint8Array>|null>
  put(key: string, bytes: Uint8Array): Promise<void>
  delete(key: string): Promise<void>
  /** Removes every file whose key begins so. */
  purge(prefix: string): Promise<void>
}
export type Access = 'edit' | 'read' | 'comment'
export type Role = Access | 'owner'
export type RoomSummary = {
  id: string; projectId: string; title: string; kind: Project['kind']
  revision: number; publishedRevision: number|null; updatedAt: string
  /** Where it stands among what the person asking has pinned. Only a directory listing says. */
  pin?: string|null
}
export type Bundle = { id: string; files: number; bytes: number; server: boolean }
export type Metadata = RoomSummary & {
  canRead: boolean; canEdit: boolean; access?: Access
  manifest: Manifest|null; draftManifest: Manifest
  bundle: Bundle|null; draftBundle: Bundle|null
}
