// The entry of the connector gateway. scripts/connectors.mjs copies it, beside the list of services,
// into the src/ folder of the pinned OpenConnector checkout and builds it from there. No upstream
// file is changed.
import { createCloudflareWorker } from './server/cloudflare.ts'
import list from './inkflow-services.json' with { type: 'json' }

const inner = createCloudflareWorker()
type Env = Parameters<typeof inner.fetch>[1] & Record<string, unknown>
type Service = { service: string; sign: string; app?: string; scopes?: string[]; write?: string[]; hidden?: string[] }
const services = list.services as Service[]

// Only what the site calls. The console, the MCP server, files, triggers and the raw provider proxy
// of the runtime answer nobody, and configuration is set on the deployment, not over HTTP.
const routes: [string, RegExp][] = [
  ['GET', /^\/health$/],
  ['GET', /^\/oauth\/callback$/],
  ['GET', /^\/api\/oauth\/configs$/],
  ['POST', /^\/api\/runtime-tokens$/],
  ['DELETE', /^\/api\/runtime-tokens\/[\w-]+$/],
  ['DELETE', /^\/api\/connections\/[a-z0-9_]+$/],
  ['DELETE', /^\/api\/scopes\/[\w.:-]+$/],
  ['GET', /^\/v1\/connections\/by-id\/[\w-]+$/],
  ['GET', /^\/v1\/connection-requests\/[\w-]+$/],
  ['GET', /^\/v1\/actions$/],
  ['POST', /^\/v1\/connections\/(?:by-id\/[\w-]+|[a-z0-9_]+)\/connect(?:\/(?:api-key|custom-credential))?$/],
  ['POST', /^\/v1\/actions\/[a-z0-9_]+\.[\w.-]+$/],
]

// Nothing that a person's account holds may be stored unencrypted, or managed without a password.
function missing(env: Env) {
  return ['OOMOL_CONNECT_ENCRYPTION_KEY', 'OOMOL_CONNECT_ADMIN_TOKEN'].filter(name => typeof env[name] !== 'string' || (env[name] as string).trim().length < 32)
    .concat(typeof env.OOMOL_CONNECT_ORIGIN === 'string' && env.OOMOL_CONNECT_ORIGIN ? [] : ['OOMOL_CONNECT_ORIGIN'])
}

// Nothing that produces a file is offered, so there is no file store. The runtime still looks into one
// when it deletes a person, and this one is always empty and takes nothing.
const noFiles = {
  list: async () => ({ objects: [], truncated: false }),
  get: async () => null,
  delete: async () => {},
  put: async () => { throw new Error('This gateway keeps no files') },
}

// The run history would hold excerpts of mail and documents, unencrypted, and nothing here reads it.
// Its rows are never written. The site keeps its own record, which holds no content.
function withoutHistory(database: Env['DB']): Env['DB'] {
  const nothing = { bind: () => nothing, run: async () => ({ success: true, meta: { changes: 1 } }) }
  return {
    prepare: query => /^\s*insert into runs\b/i.test(query) ? nothing as unknown as ReturnType<Env['DB']['prepare']> : database.prepare(query),
    batch: statements => database.batch(statements),
  }
}

const configured = new WeakMap<object, Env>()
let unused = ''

/** The deployment's own settings, with the fixed rules of this gateway laid over them. */
function settings(env: Env): Env {
  const known = configured.get(env)
  if (known) return known
  unused ||= crypto.randomUUID() + crypto.randomUUID()
  // Applications and their permissions come only from the CONNECTORS_ settings and the list of
  // services, so nothing set for another purpose can widen what a person is asked to approve.
  const next: Record<string, unknown> = Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('OAUTH_')))
  const write = String(env.CONNECTORS_WRITE ?? '').split(/[\s,]+/)
  for (const item of services) {
    if (item.sign !== 'approve') continue
    // One application at Google covers all of its services.
    const app = 'CONNECTORS_' + item.app!.toUpperCase()
    const id = env[app + '_CLIENT_ID'], secret = env[app + '_CLIENT_SECRET']
    if (!id || !secret) continue
    const name = 'OAUTH_' + item.service.toUpperCase()
    next[name + '_CLIENT_ID'] = id
    next[name + '_CLIENT_SECRET'] = secret
    next[name + '_SCOPES'] = [...item.scopes!, ...(write.includes(item.service) ? item.write ?? [] : [])].join(' ')
  }
  Object.assign(next, {
    TRANSIT_FILES: noFiles,
    DB: withoutHistory(env.DB),
    OOMOL_CONNECT_ALLOWED_ACTIONS: services.map(item => item.service + '.*').join(','),
    OOMOL_CONNECT_BLOCKED_ACTIONS: services.flatMap(item => (item.hidden ?? []).map(action => item.service + '.' + action)).join(','),
    OOMOL_CONNECT_BLOCKED_PROXIES: '*',
    OOMOL_CONNECT_BLOCKED_TRIGGERS: '*',
    // Should a later version write the history another way, at most one row of it stays.
    OOMOL_CONNECT_RUN_LIMIT: '1',
    // Without it, a runtime that has issued no token yet lets anyone run actions.
    OOMOL_CONNECT_RUNTIME_TOKEN: unused,
  })
  configured.set(env, next as Env)
  return next as Env
}

export default {
  async fetch(request: Request, env: Env, context: Parameters<typeof inner.fetch>[2]) {
    const absent = missing(env)
    if (absent.length) return Response.json({ error: 'not_configured', missing: absent }, { status: 503 })
    const { pathname } = new URL(request.url)
    if (!routes.some(([method, path]) => method === request.method && path.test(pathname))) {
      return Response.json({ error: 'not_found' }, { status: 404 })
    }
    return inner.fetch(request, settings(env), context)
  },
}
