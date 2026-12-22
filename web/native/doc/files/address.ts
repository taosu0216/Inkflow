import { useCallback, useContext, useEffect, useState } from 'react'
import { client } from '../../../session'
import { DocumentContext } from '../blocks'

/** Where a player, a reader of text or a download gets the file. Null where the page cannot reach any work. */
export function useAddress(src: string) {
  const { room, publishedId } = useContext(DocumentContext)
  const id = publishedId ?? room?.id, key = publishedId ? '' : room?.key
  const get = useCallback(async () => {
    const name = src.slice(6).replace('.', '-')
    if (publishedId) return '/api/p/' + publishedId + '/assets/' + name
    // Members and readers of their own session send a cookie. An invitation key cannot ride on a video element.
    return key ? (await client.assetLink({ id: id!, key }, src)).url : '/api/rooms/' + id + '/assets/' + name
  }, [src, id, key, publishedId])
  return id ? get : null
}

export type Address = NonNullable<ReturnType<typeof useAddress>>

export function useUrl(address: Address) {
  const [state, set] = useState<{ url?: string; failed?: boolean }>({})
  const load = useCallback(() => address().then(url => { set({ url }); return url }, () => { set({ failed: true }); return undefined }), [address])
  useEffect(() => { void load() }, [load])
  return { ...state, reload: load, fail: () => set({ failed: true }) }
}
