import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** `heard` and `round` are what this folder has already been told, so the same answer is not returned again. */
export type Read = { heard?: string; round?: number; asked?: string[] }
export type Work = Read & { origin: string; id: string; revision: number; sent?: string[] }

// Work IDs are not credentials. They may live in the project beside the files.
const ledger = 'works'
/** Works opened by ID have no local file, so what was read is noted apart from the ledger. */
const notes = 'read'
/** Scripts that came with someone's work. They run only after a person or an agent has looked at them. */
const fetched = 'fetched'

const here = () => process.cwd()
const at = (root: string, name: string) => join(root, '.inkflow', name + '.json')
function saved<T>(root: string, name: string): Record<string, T> {
  try { return JSON.parse(readFileSync(at(root, name), 'utf8')) } catch { return {} }
}
function store(root: string, name: string, value: object) {
  mkdirSync(join(root, '.inkflow'), { recursive: true })
  writeFileSync(at(root, name), JSON.stringify(value, null, 1) + '\n')
}
const real = (path: string) => { try { return realpathSync(path) } catch { return path } }
/** A file reached through a link has two addresses. Either may have been written down. */
const addresses = (path: string) => { const full = resolve(path); return [...new Set([full, join(real(dirname(full)), basename(full))])] }
const names = (root: string, path: string) => [...new Set(addresses(path).map(full => relative(root, full) || '.'))]
/** In a shared folder such as /tmp, somebody else's record must not say where a file goes. */
const own = (root: string) => { try { return statSync(at(root, ledger)).uid === (process.getuid?.() ?? 0) } catch { return false } }

/** The folder a command runs in, then the file's own folder and those above it. A file stays the same work wherever it is pushed from. */
function roots(path: string) {
  const found = [here()]
  for (const full of addresses(path)) for (let root = full; ; root = dirname(root)) {
    if (!found.includes(root) && own(root)) found.push(root)
    if (root === dirname(root)) break
  }
  return found
}
/** Where a file is written down: here, and also beside it when it lies elsewhere. */
function homes(path: string) {
  const within = relative(here(), addresses(path)[0]), outside = within.startsWith('..') || isAbsolute(within)
  return outside ? [here(), dirname(resolve(path))] : [here()]
}
const entry = (all: Record<string, unknown>, root: string, path: string) => names(root, path).find(name => Object.hasOwn(all, name))

export function find(path: string, origin: string): Work | undefined {
  const held = roots(path).flatMap(root => {
    const all = saved<Work>(root, ledger), name = entry(all, root, path)
    return name !== undefined && all[name].origin === origin ? [all[name]] : []
  })
  // Two folders can know the same work. The one that saw the later version is right.
  return held.filter(work => work.id === held[0].id).reduce<Work | undefined>((best, work) => best && best.revision >= work.revision ? best : work, undefined)
}

export function record(path: string, origin: string, work: { id: string; revision: number } & Partial<Work>) {
  const known = find(path, origin), next = { ...known?.id === work.id && known, ...work, origin }
  const holders = roots(path).filter(root => { const all = saved<Work>(root, ledger), name = entry(all, root, path); return name !== undefined && all[name].origin === origin })
  let written = false, problem: unknown
  for (const root of new Set([...homes(path), ...holders])) {
    const all = saved<Work>(root, ledger)
    try { store(root, ledger, { ...all, [entry(all, root, path) ?? names(root, path)[0]]: next }); written = true }
    // Either folder may be closed to writing. One record is enough to go on.
    catch (error) { problem = error }
  }
  if (!written) throw problem
}

/** Everything written down in the folder a command runs in. */
export const local = () => saved<Work>(here(), ledger)
/** Something other than a file, such as the address of a page that is being made. */
export const recordName = (name: string, work: Work) => store(here(), ledger, { ...local(), [name]: work })

let named: string | undefined
/** The work a path stands for. Later questions about that work are answered from the same path. */
export function open(path: string, origin: string) {
  const work = find(path, origin)
  if (work) named = path
  return work
}
export function recordedBy(id: string, origin: string): [string, Work] | undefined {
  const path = named !== undefined && find(named, origin)?.id === id ? named
    : Object.entries(local()).find(([, work]) => work.id === id && work.origin === origin)?.[0]
  const work = path === undefined ? undefined : find(path, origin)
  return work?.id === id ? [path!, work] : undefined
}

export const position = (id: string, origin: string): Read => recordedBy(id, origin)?.[1] ?? saved<Read>(here(), notes)[origin + '/room/' + id] ?? {}
export function keep(id: string, origin: string, read: Read) {
  const known = recordedBy(id, origin), address = origin + '/room/' + id, all = saved<Read>(here(), notes)
  if (known) record(known[0], origin, { id, revision: known[1].revision, ...read })
  else store(here(), notes, { ...all, [address]: { ...all[address], ...read } })
}

export function markFetched(path: string, id: string) {
  let written = false, problem: unknown
  for (const root of homes(path)) try { store(root, fetched, { ...saved(root, fetched), [names(root, path)[0]]: id }); written = true } catch (error) { problem = error }
  if (!written) throw problem
}
/** Asked in every folder above the script as well, so running from elsewhere does not get around it. */
export const isFetched = (path: string) => [here(), ...addresses(path).flatMap(full => {
  const above: string[] = []
  for (let root = dirname(full); ; root = dirname(root)) { above.push(root); if (root === dirname(root)) return above }
})].some(root => entry(saved(root, fetched), root, path) !== undefined)
