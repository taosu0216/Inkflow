// The two pages that change without a reload: a work, and the page where works begin.
export type Route = { kind: 'work' | 'start'; id?: string; /** The invitation in the address. It belongs to this work alone. */ key: string }

export function routeOf(url: URL): Route | undefined {
  const work = /^\/room\/([\w-]+)\/?$/.exec(url.pathname)
  if (work) return { kind: 'work', id: work[1], key: new URLSearchParams(url.hash.slice(1)).get('edit') ?? '' }
  // The sample and a permit to create open straight into the editor.
  if (url.pathname === '/new') return { kind: /[?&]sample\b/.test(url.search) || url.hash.startsWith('#start=') ? 'work' : 'start', key: '' }
}

type Shell = { show: (url: URL) => Promise<unknown>; moved: (url: URL) => void }
let shell: Shell | undefined

export function takeOver(next: Shell) {
  shell = next
  return () => { if (shell === next) shell = undefined }
}

/** Opens an address: in place where it can, and as a new page from anywhere else. Settles once it is on screen. */
export async function go(address: string) {
  const url = new URL(address, location.href)
  if (shell && url.origin === location.origin && routeOf(url)) await shell.show(url)
  else location.assign(url)
}

/** The work on screen got an address of its own. Nothing is opened again. */
export function readdress(address: string) {
  history.replaceState(history.state, '', address)
  shell?.moved(new URL(location.href))
}
