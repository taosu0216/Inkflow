import { useEffect, useMemo, useRef, useState } from 'react'
import type { Project, Room } from '../../src/domain'
import { client } from '../session'

// The page is cut off from the network, so a picture of the work travels into it as bytes. Its stored address stays at
// the end, where a browser ignores it and the editor can still tell which file this is.
const stored = /asset:[a-f0-9]{64}\.(?:png|jpg|webp|gif)/g
// Kept by work: a page must never receive a file that only another work of this reader's may read.
const loaded = new Map<string, string>(), loading = new Map<string, Promise<void>>(), failed = new Set<string>()
const key = (room: Room, published: boolean, src: string) => [published ? 'p' : 'room', room.id, src].join('/')
const read = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

export const pictureOf = (room: Room, published: boolean, src: string) => loaded.get(key(room, published, src))
export async function keepPicture(room: Room, src: string, blob: Blob) {
  loaded.set(key(room, false, src), await read(blob) + '#' + src)
}
export function fetchPicture(room: Room, published: boolean, src: string) {
  const at = key(room, published, src)
  if (loaded.has(at)) return Promise.resolve()
  let wait = loading.get(at)
  if (!wait) loading.set(at, wait = client.image(room, src, published).then(read).then(url => { loaded.set(at, url + '#' + src) }, () => { failed.add(at) })
    .finally(() => loading.delete(at)))
  return wait
}

/** The work with its own pictures written into its files. Undefined until the first ones have arrived. */
export function usePictures(project: Project, room: Room | undefined, publishedId: string | undefined) {
  const names = useMemo(() => project.kind === 'html' || project.kind === 'react' ? [...new Set(Object.values(project.files).join('\n').match(stored))] : [], [project])
  const [turn, again] = useState(0)
  const published = !!publishedId, id = publishedId ?? room?.id
  const target = publishedId ? { id: publishedId, key: '' } : room
  const waiting = target ? names.filter(src => !loaded.has(key(target, published, src)) && !failed.has(key(target, published, src))) : []
  useEffect(() => {
    if (!waiting.length) return
    let current = true
    void Promise.all(waiting.map(src => fetchPicture(target!, published, src))).then(() => { if (current) again(n => n + 1) })
    return () => { current = false }
  }, [id, waiting.join()])
  const last = useRef<Project>(undefined)
  const ready = useMemo(() => {
    if (waiting.length) return
    if (!target || !names.length) return project
    return { ...project, files: Object.fromEntries(Object.entries(project.files).map(([name, text]) =>
      [name, text.replace(stored, src => loaded.get(key(target, published, src)) ?? src)])) }
  }, [project, id, turn, waiting.length])
  // While a new picture is on its way the page stays as it was.
  if (ready) last.current = ready
  return last.current
}
