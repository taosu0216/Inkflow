import { Rows } from '../../shell/Wait'
import { useContext, useEffect, useState, type CSSProperties } from 'react'
import { readPreference, writePreference } from '../../shell/api'
import { client } from '../../session'
import { DocumentContext } from './blocks'

const cache = new Map<string, Promise<string>>()
/** Pictures need the same permission as the work, so they are fetched rather than linked. */
function usePicture(src?: string) {
  const { room, publishedId } = useContext(DocumentContext)
  const [state, show] = useState<{ url?: string; failed?: boolean }>({})
  const inside = src?.startsWith('asset:')
  useEffect(() => {
    if (!src || !inside) return
    let current = true
    const target = publishedId ? { id: publishedId, key: '' } : room
    if (!target) { show({ failed: true }); return }
    const key = [publishedId ? 'p' : 'room', target.id, src].join('/')
    const load = cache.get(key) ?? client.image(target, src, !!publishedId).then(blob => URL.createObjectURL(blob))
    cache.set(key, load)
    load.then(url => { if (current) show({ url }) }, () => { cache.delete(key); if (current) show({ failed: true }) })
    return () => { current = false }
  }, [src, inside, room, publishedId])
  return inside ? state : { url: src }
}

/** How large each picture was when last seen, so that its place is kept exactly the next time. */
function shapes(): Record<string, [number, number]> {
  try { return JSON.parse(readPreference('pictures') || '{}') ?? {} } catch { return {} }
}
function keepShape(src: string, { naturalWidth: wide, naturalHeight: tall }: HTMLImageElement) {
  const kept = shapes()
  if (!src.startsWith('asset:') || !wide || kept[src]) return
  writePreference('pictures', JSON.stringify(Object.fromEntries([...Object.entries(kept).slice(-199), [src, [wide, tall]]])))
}

export function Photo({ src, alt, width }: { src: string; alt: string; width?: number }) {
  const { url, failed } = usePicture(src)
  const [shape] = useState(() => shapes()[src])
  return failed ? <p role="status" className="ink-missing">图片读取失败：{alt}</p>
    : url ? <img src={url} alt={alt} draggable={false} style={width ? { width } : undefined} onLoad={event => keepShape(src, event.currentTarget)} />
      : <Rows label="正在读取图片" shape="box" style={{ '--tall': shape ? 'auto' : undefined, aspectRatio: shape && shape[0] / shape[1], width: width ?? shape?.[0] ?? 640, maxWidth: '100%', margin: '0 auto' } as CSSProperties} />
}
