import { Suspense, type Ref } from 'react'
import type { Room } from '../../sdk/client'
import type { Project } from '../../src/domain'
import type { NativeActions } from '../native/toolbar'
import { Preview, preparePreview } from '../Preview'
import { preloadable } from './preload'

const NativeSurface = preloadable(() => import('../native'))
const Bundle = preloadable(() => import('../Bundle'))

/** Fetches the code that shows this kind of work. */
export function prepare({ kind }: Project) {
  return kind === 'document' || kind === 'board' ? NativeSurface.fetch() : kind === 'bundle' ? Bundle.fetch() : preparePreview(kind)
}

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
