import { createContext } from 'react'

/** The way to the page being edited. The preview plugs its frame in, and the editor talks through it. */
export type PageLink = ReturnType<typeof createLink>

export function createLink() {
  let post: ((message: object) => void) | undefined
  const listeners = new Set<(data: unknown) => void>()
  const receive = (data: unknown) => listeners.forEach(listen => listen(data))
  return {
    frame: undefined as HTMLIFrameElement | undefined,
    /** The page of a package on show, and the script its pages are given. */
    page: '',
    code: undefined as string | undefined,
    receive,
    send(message: object) { post?.(message) },
    listen(listen: (data: unknown) => void) { listeners.add(listen); return () => { listeners.delete(listen) } },
    attach(frame: HTMLIFrameElement, send: (message: object) => void) {
      this.frame = frame
      post = send
      // A new page knows nothing yet, so whoever is listening says everything again.
      receive({ type: 'attached' })
    },
    detach() { post = undefined; this.frame = undefined },
  }
}

/** Given only around a draft that may be edited. */
export const InspectContext = createContext<PageLink | undefined>(undefined)
