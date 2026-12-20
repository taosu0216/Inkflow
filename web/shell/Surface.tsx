import { lazy, Suspense, type Ref } from 'react'
import type { Room } from '../../sdk/client'
import type { Project } from '../../src/domain'
import type { NativeActions } from '../native/toolbar'
import { Preview } from '../Preview'

const NativeSurface = lazy(() => import('../native'))
const Bundle = lazy(() => import('../Bundle'))

export function Surface(props: NativeActions & {
  project: Project
  room?: Room
  publishedId?: string
  readOnly?: boolean
  localPreview?: boolean
  onChange?: (project: Project) => void
  onReload?: () => void
  onPending?: (pending: boolean) => void
  onSnapshot?: (revision: number, content: string) => void
  draftRef?: Ref<() => Project>
}) {
  if (props.project.kind === 'document' || props.project.kind === 'board')
    return <Suspense fallback={<div role="status" style={{ padding: 32 }}>正在打开作品…</div>}>
      <NativeSurface {...props} />
    </Suspense>
  if (props.project.kind === 'bundle')
    return <Suspense fallback={<p role="status">正在打开作品包…</p>}><Bundle {...props}/></Suspense>
  return <Preview project={props.project} publishedId={props.publishedId} room={props.localPreview ? undefined : props.room} />
}
