import type { Project, Snapshot } from '../../src/domain'

export type Revision = {
  draft: Project
  revision: number
  dirty: boolean
  conflict: boolean
}

// A newer edit can arrive after the user chooses to discard the previous one.
export function reconcile(current: Revision, snapshot: Snapshot, discard?: Project): Revision {
  if (snapshot.revision < current.revision) return current
  const changed = snapshot.revision > current.revision
  if (discard !== current.draft) {
    if (!changed) return current
    if (current.dirty) return { ...current, conflict: true }
  }
  return { draft: snapshot.draft, revision: snapshot.revision, dirty: false, conflict: false }
}
