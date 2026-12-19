import type { Manifest } from './domain'

export type Row = { id: string; key: string; version: number; value: unknown; mine: boolean }
export type StoredRow = Omit<Row, 'mine'> & { writer: string }

// All calls inside a change are synchronous. Providers must serialize each read-check-write.
export interface RecordStore {
  rows(bucket: string): StoredRow[]
  nextVersion(): number
  put(bucket: string, row: StoredRow): void
  remove(bucket: string, id: string): void
}

export const recordLimits = {rowsPerCollection: 128, valueBytes: 4096, keyLength: 100, batchSize: 16}
export class CommandError extends Error {
  readonly code: string
  readonly status: 400 | 403 | 409 | 413
  constructor(code: string, status: 400 | 403 | 409 | 413) {
    super(code)
    this.code = code
    this.status = status
  }
}

export function execute(store: RecordStore, spec: Manifest, viewer: string, input: unknown, server=false) {
  if (!input || typeof input !== 'object') throw new CommandError('invalid_command', 400)
  const { op, collection, key, value, ifVersion } = input as Record<string, unknown>
  if (typeof collection !== 'string' || !Object.hasOwn(spec.collections, collection)) {
    throw new CommandError('forbidden', 403)
  }
  const scope = spec.collections[collection]
  if(scope==='server'&&!server) throw new CommandError('forbidden',403)
  // Switching access modes must never expose old private data.
  const bucket = scope + ':' + collection
  const stored = store.rows(bucket)
  let changed = false
  if (op !== 'list') {
    if ((op !== 'put' && op !== 'remove') || typeof key !== 'string' || !key.trim() ||
        key.length > recordLimits.keyLength ||
        (ifVersion !== undefined && (!Number.isSafeInteger(ifVersion) || Number(ifVersion) < 0))) {
      throw new CommandError('invalid_command', 400)
    }
    const idx = stored.findIndex(r => r.key === key && (scope === 'shared'||scope==='server'||r.writer === viewer))
    const prev = stored[idx]
    if (ifVersion !== undefined && (prev?.version ?? 0) !== ifVersion) throw new CommandError('conflict', 409)
    if (op === 'put') {
      const json = JSON.stringify(value)
      if (json === undefined) throw new CommandError('invalid_command', 400)
      if (new TextEncoder().encode(json).length > recordLimits.valueBytes ||
          (!prev && stored.length >= recordLimits.rowsPerCollection)) {
        throw new CommandError('limit_exceeded', 413)
      }
      const updated = {
        id: prev?.id ?? crypto.randomUUID(), key, value: JSON.parse(json), writer: viewer,
        version: store.nextVersion(),
      }
      store.put(bucket, updated)
      stored[idx < 0 ? stored.length : idx] = updated
      changed = true
    } else if (prev) {
      store.remove(bucket, prev.id)
      stored.splice(idx, 1)
      changed = true
    }
  }
  const rows: Row[] = stored
    .filter(row => scope !== 'private' || row.writer === viewer)
    .map(({ id, key, value, version, writer }) => ({ id, key, value, version, mine: writer === viewer }))
  return {rows, notify: changed && (scope==='public'||scope==='shared') ? collection : null}
}

/** Invoke inside a single provider transaction. Announce affected collections only after it commits. */
export function batch(store:RecordStore,spec:Manifest,viewer:string,commands:unknown,server=false) {
  if(!Array.isArray(commands)||!commands.length) throw new CommandError('invalid_command',400)
  if(commands.length>recordLimits.batchSize) throw new CommandError('limit_exceeded',413)
  const changed=new Set<string>()
  const rows=commands.map(command=>{
    if(!command||!['put','remove'].includes(command.op)) throw new CommandError('invalid_command',400)
    const result=execute(store,spec,viewer,command,server)
    if(result.notify) changed.add(result.notify)
    return command.op==='remove'?null:result.rows.find(row=>row.key===command.key&&row.mine)!
  })
  return {rows,notify:[...changed]}
}

export function createMemoryStore() {
  let version = 0
  let buckets = new Map<string,Map<string,StoredRow>>()
  const store: RecordStore = {
    rows(bucket) { return Array.from(buckets.get(bucket)?.values() ?? []) },
    nextVersion() { return ++version },
    put(bucket, row) {
      if (!buckets.has(bucket)) buckets.set(bucket,new Map())
      buckets.get(bucket)!.set(row.id, row)
    },
    remove(bucket,id) { buckets.get(bucket)?.delete(id) },
  }
  const run=(spec:Manifest,viewer:string,command:unknown):Row[] =>
    structuredClone(execute(store,spec,viewer,command).rows)
  return Object.assign(run,{
    batch(spec:Manifest,viewer:string,commands:unknown) {
      const before=structuredClone(buckets),counter=version
      try {return structuredClone(batch(store,spec,viewer,commands))}
      catch(error) {buckets=before;version=counter;throw error}
    },
  })
}
