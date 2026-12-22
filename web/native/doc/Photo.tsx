import { useContext, useEffect, useState } from 'react'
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

export function Photo({ src, alt, width }: { src: string; alt: string; width?: number }) {
  const { url, failed } = usePicture(src)
  return failed ? <p role="status" className="ink-missing">图片读取失败：{alt}</p>
    : url ? <img src={url} alt={alt} draggable={false} style={width ? { width } : undefined} /> : <p role="status" className="ink-missing">正在读取图片…</p>
}
