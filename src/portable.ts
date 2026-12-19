import variant from '@jitl/quickjs-wasmfile-release-sync'
// @ts-expect-error The Worker bundler provides this generated binary as a compiled WebAssembly.Module.
import wasmModule from './engine.generated.wasm'
import {
  newQuickJSWASMModuleFromVariant, newVariant, Scope,
  type QuickJSDeferredPromise, type QuickJSHandle, type QuickJSWASMModule,
} from 'quickjs-emscripten-core'
import { denied, guestFetch, isolate, maxCalls, RuntimeLimit, type RunFunction } from './functions-host'

let engine: Promise<QuickJSWASMModule> | undefined

// These types live entirely in the guest. The only function crossing the boundary accepts JSON strings.
const adapter = `
globalThis.Request = class {
  constructor(url, options) {
    this.url = url
    this.method = options.method
    this.body = options.body
    this.headers = new Map([['content-type', 'application/json']])
  }
  async text() { return this.body }
  async json() { return JSON.parse(this.body) }
}
globalThis.Response = class {
  constructor(body, options = {}) {
    this.body = String(body)
    this.status = options.status ?? 200
    this.ok = this.status >= 200 && this.status < 300
  }
  static json(value, options) { return new Response(JSON.stringify(value), options) }
  async text() { return this.body }
  async json() { return JSON.parse(this.body) }
}
${guestFetch}
;(async function execute(module, path, body, send) {
  const response = await run(module.default, path, body, send)
  if (!(response instanceof Response)) throw Error('Invalid response')
  return JSON.stringify({status:response.status, body:await response.text()})
})
`

type Reply = { ref: QuickJSDeferredPromise; value: string }

export const portableRuntime: RunFunction = isolate(async ({ code, path, body, invoke, deadline }) => {
  // The module is reusable. Each invocation has its own JS heap, job queue and limits.
  engine ??= newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmModule }))
  const module = await engine
  return Scope.withScopeAsync(async scope => {
    const runtime = scope.manage(module.newRuntime())
    runtime.setMemoryLimit(8 * 1024 * 1024)
    runtime.setMaxStackSize(256 * 1024)
    // Worker clocks need not advance during synchronous execution.
    let ticks = 0, jobs = 0, calls = 0
    runtime.setInterruptHandler(() => ++ticks > 32)
    const vm = scope.manage(runtime.newContext())
    const pending = new Map<QuickJSDeferredPromise, Promise<Reply>>()

    function checked<T>(result: { value: T; error?: undefined } | { error: QuickJSHandle }) {
      if (result.error) {
        result.error.dispose()
        if (ticks > 32) throw new RuntimeLimit()
        throw Error('Guest execution failed')
      }
      return result.value
    }

    // A callback may settle after a completed or aborted request. Only this pump touches the VM.
    const send = scope.manage(vm.newFunction('send', (op, payload) => {
      if (++calls > maxCalls) return vm.newString(denied(429))
      if (!op || !payload || vm.typeof(op) !== 'string' || vm.typeof(payload) !== 'string') {
        return vm.newString(denied(400))
      }
      const ref = vm.newPromise()
      pending.set(ref, invoke(vm.getString(op), vm.getString(payload)).then(value => ({ ref, value })))
      return ref.handle
    }))

    async function settle(handle: QuickJSHandle) {
      for (;;) {
        const state = vm.getPromiseState(handle)
        if (state.type === 'fulfilled') return state.notAPromise ? handle : scope.manage(state.value)
        if (state.type === 'rejected') {
          state.error.dispose()
          if (ticks > 32) throw new RuntimeLimit()
          throw Error('Rejected guest promise')
        }
        if (runtime.hasPendingJob()) {
          jobs += checked(runtime.executePendingJobs(32))
          if (jobs > 256) throw new RuntimeLimit()
          continue
        }
        if (!pending.size) throw Error('Unsettled guest promise')
        const { ref, value } = await Promise.race([...pending.values(), deadline])
        pending.delete(ref)
        const result = vm.newString(value)
        try { ref.resolve(result) } finally { result.dispose() }
      }
    }

    try {
      const execute = scope.manage(checked(vm.evalCode(adapter, 'adapter.js', { type: 'global' })))
      const exports = await settle(scope.manage(checked(vm.evalCode(code, 'server.js', { type: 'module' }))))
      const call = vm.callFunction(execute, vm.undefined, exports, scope.manage(vm.newString(path)),
        scope.manage(vm.newString(body)), send)
      const response = await settle(scope.manage(checked(call)))
      if (vm.typeof(response) !== 'string') throw Error('Invalid guest response')
      const parsed = JSON.parse(vm.getString(response))
      if (!Number.isInteger(parsed?.status) || typeof parsed?.body !== 'string') throw Error('Invalid response')
      return new Response(parsed.body, { status: parsed.status })
    } finally {
      for (const ref of pending.keys()) ref.dispose()
    }
  })
})
