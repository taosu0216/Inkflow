import { Suspense, type Ref } from 'react'
import type { Room } from '../../sdk/client'
import type { Project } from '../../src/domain'
import type { NativeActions } from '../native/toolbar'
import { Preview, preparePreview } from '../Preview'
import { preloadable } from './preload'
import { lookFor, Outline } from './Wait'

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
  const { kind } = props.project, native = kind === 'document' || kind === 'board'
  const look = lookFor(kind, props.publishedId ?? props.room?.id)
  // A document and a board bring their own bar with the name.
  const waiting = <><Outline look={look} bar={native && !props.publishedId} open={!!props.publishedId} />
    {native && props.menu && <div style={{ position: 'absolute', top: 8, left: 18 }}>{props.menu}</div>}</>
  if (native)
    return <Suspense fallback={waiting}>
      <NativeSurface {...props} />
    </Suspense>
  if (props.project.kind === 'bundle')
    return <Suspense fallback={waiting}><Bundle {...props} cover={look}/></Suspense>
  return <Preview project={props.project} publishedId={props.publishedId} room={props.localPreview ? undefined : props.room} cover={look} />
}
