import { RpcTarget, type WorkerEntrypoint } from 'cloudflare:workers'
import { guestFetch, isolate, maxCalls, type Invoke, type RunFunction } from './functions-host'
export type { RunFunction } from './functions-host'

// Only invoke crosses the RPC boundary. The callbacks and their request credentials stay in the host.
class Capabilities extends RpcTarget {
  #invoke: Invoke
  constructor(invoke: Invoke) {
    super()
    this.#invoke = invoke
  }
  invoke(operation: string, raw: string) {
    return this.#invoke(operation, raw)
  }
}

declare class RuntimeWorker extends WorkerEntrypoint {
  run(path: string, body: string, host: Capabilities): Promise<Response>
}

const entrypoint = `
import { WorkerEntrypoint } from 'cloudflare:workers'
import app from './server.js'
${guestFetch}
export default class extends WorkerEntrypoint {
  run(path, body, host) {
    return run(app, path, body, (operation, raw) => host.invoke(operation, raw))
  }
}
`

export function createRuntime(loader: WorkerLoader): RunFunction {
  return isolate(async ({ code, path, body, invoke }) => {
    // Reusing a version's isolate across viewers would also share an author's global variables.
    const worker = loader.load({
      compatibilityDate: '2026-06-01', mainModule: 'index.js',
      modules: { 'index.js': entrypoint, 'server.js': code }, globalOutbound: null,
      limits: { cpuMs: 25, subRequests: maxCalls },
    })
    return worker.getEntrypoint<RuntimeWorker>().run(path, body, new Capabilities(invoke))
  })
}
