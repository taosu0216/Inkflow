/**
 * Accounts kept by the connector gateway, a pinned OpenConnector that only this server can reach.
 *
 * The gateway is built for one administrator. People are kept apart by its scopes: each person gets
 * a token that the gateway itself confines to that person's accounts, pending sign-ins and results.
 * The administrator's password is used to issue those tokens, to read which applications are set up
 * and to delete, never to read or use an account.
 */
import { digest, json, object, readBytes } from '../http'
import type { Identity } from '../identity'
import { finish } from '../oauth'
import type { Database } from '../platform'
import { vault } from '../vault'
import { ofApp } from './catalog'
import { keep, type Undelivered } from './revoke'
import list from './openconnector-services.json'
import { SourceProblem, type Ability, type Account, type Offer, type Owner, type ServiceSource } from './source'

/** A source that also answers the approval page coming back, and forgets a deleted account. */
export type Gateway = ServiceSource & {
  returned(request: Request, user: Identity | null): Promise<Response>
  forget(person: string): Promise<void>
}

type Service = {
  service: string; label: string; group: string; sign: Offer['sign']; fields?: Offer['fields']
  auth?: string; app?: string; publicReads?: boolean; scopes?: string[]; hidden?: string[]
  /** The most used operations: name, Chinese title and one sentence. */
  featured?: [string, string, string][]
}
/** `holder` is the person whose token at the gateway reaches the account. See `handOver`. */
type Held = { id: string; person: string; service: string; holder: string }
type Application = { service: string; configured: boolean; expectedRedirectUri: string }
type Connected = { id: string; service: string; alias: string; providerAccountId: string; accountLabel: string; scopes?: string[] }
type Declared = { name: string; description: string; operationType: string; requiredScopes: string[]; inputSchema: Record<string, unknown> }
type Context = { db: Database; cipher: string; token: string; send: (request: Request) => Promise<Response> }

const services = new Map((list.services as Service[]).map(item => [item.service, item]))
const implies: Record<string, string[]> = list.implies
const actionName = /^[A-Za-z0-9_.-]{1,100}$/
// The directory marks each action. A name that sounds like a change is not believed to be a read.
const changes = /^(?:accept|add|append|apply|approve|archive|assign|ban|block|cancel|change|clear|close|complete|copy|create|decline|del|delete|disable|dismiss|dispatch|edit|empty|enable|export|follow|forward|grant|hide|import|insert|invite|join|kick|leave|lock|mark|merge|modify|move|open|patch|pin|post|publish|remind|remove|rename|reopen|reorder|replace|reply|request|rerequest|rerun|resolve|restore|revert|revoke|run|schedule|send|set|share|solve|star|start|stop|submit|subscribe|transfer|trash|trigger|unarchive|unfollow|unhide|unlock|unpin|unstar|unsubscribe|untrash|update|upload|write|batch_(?:add|clear|create|delete|modify|remove|send|update))(?![a-z])/
const reasons: Record<string, string> = {
  invalid_input: '你在授权页上没有同意。',
  request_superseded: '同一个服务又发起了一次连接，请在新打开的页面里完成。',
}
const maxResult = 1024 * 1024
// Direct sign-ins end on the same channel, so the panel hears either kind.
const channel = 'inkflow:service'

const unreachable = () => new SourceProblem('连接器网关暂时用不了，请稍后再试。', 502)
const gone = () => new SourceProblem('这个连接已经不在了，请重新添加。', 401)
const refusal = (status: number, error: string, message: string) => json({ error, message }, status)

async function answer<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok || !object(body) || !body.data) throw unreachable()
  return body.data as T
}

const scopeOf = async (person: string) => 'u.' + (await digest(person)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

function title(name: string) {
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.]+/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Reads are offered when any of their permissions is held and left to the service to refuse. Changes need them all. */
function permitted(item: Service, action: Declared, held: Set<string>) {
  const reading = action.operationType === 'read'
  // Without a permission for private work, GitHub still answers about public repositories.
  if (reading && item.publicReads || !action.requiredScopes.length) return true
  return reading ? action.requiredScopes.some(scope => held.has(scope)) : action.requiredScopes.every(scope => held.has(scope))
}

export function openConnector({ db, cipher, token: admin, send }: Context): Gateway {
  async function call(method: string, path: string, bearer?: string, body?: unknown, headers?: Record<string, string>) {
    try {
      // The host name is never looked up: a service binding goes to the gateway whatever it says.
      return await send(new Request('https://connectors.internal' + path, {
        method, redirect: 'manual', signal: AbortSignal.timeout(30000),
        headers: { ...bearer && { Authorization: 'Bearer ' + bearer }, ...body !== undefined && { 'Content-Type': 'application/json' }, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      }))
    } catch { throw unreachable() }
  }

  /** The gateway lets go of a credential whether or not the other service could be told. */
  async function later(removed: Response) {
    const said = await removed.json().catch(() => null) as { undelivered?: Undelivered[] } | null
    if (said?.undelivered?.length) await keep(db, cipher, said.undelivered)
  }

  async function keyOf(person: string): Promise<string> {
    const box = await vault(cipher), record = 'gateway:' + person
    const kept = await db.one<{ token: string }>('SELECT token FROM gateway_people WHERE person=?', person)
    if (kept) return box.open<string>(record, kept.token)
    const response = await call('POST', '/api/runtime-tokens', admin, { name: 'inkflow', scope: await scopeOf(person), allowConnect: true })
    if (!response.ok) throw unreachable()
    const issued = await response.json() as { token: string; record: { id: string } }
    const saved = await db.run('INSERT OR IGNORE INTO gateway_people(person,token) VALUES(?,?)', person, await box.lock(record, issued.token))
    if (saved) return issued.token
    // Two first requests of one person at once: one token is enough.
    await call('DELETE', '/api/runtime-tokens/' + issued.record.id, admin)
    return keyOf(person)
  }

  /** Everything that reads or uses an account goes through here, as that person and no one else. */
  async function as(person: string, method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    const response = await call(method, path, await keyOf(person), body, headers)
    if (response.status !== 401) return response
    const said = await response.clone().json().catch(() => null) as { errorCode?: string; meta?: { actionId?: string } } | null
    // Only the gateway's own refusal of the token: an action that reached a service must not run twice.
    if (said?.errorCode !== 'unauthorized' || said.meta?.actionId) return response
    await db.run('DELETE FROM gateway_people WHERE person=?', person)
    return call(method, path, await keyOf(person), body, headers)
  }

  const held = (account: Account) => db.one<Held>('SELECT id,person,service,COALESCE(holder,person) AS holder FROM gateway_accounts WHERE id=? AND service=?',
    account.id, account.service)
  async function own(owner: Owner, service: string, again?: Account) {
    if (!again) return
    const row = await held(again)
    if (!row || row.person !== owner.person || row.service !== service) throw gone()
    return row
  }

  async function applications() {
    const response = await call('GET', '/api/oauth/configs', admin)
    if (!response.ok) throw unreachable()
    return (await response.json() as Application[]).filter(item => item.configured)
  }

  async function connected(holder: string, id: string) {
    const response = await as(holder, 'GET', '/v1/connections/by-id/' + encodeURIComponent(id))
    if (response.status === 404) throw gone()
    return answer<Connected>(response)
  }

  async function record(person: string, holder: string, service: string, id: string, identity: string) {
    await db.run('INSERT INTO gateway_accounts(id,person,service,identity,holder) VALUES(?,?,?,?,?) ' +
      'ON CONFLICT(id) DO UPDATE SET identity=excluded.identity WHERE person=excluded.person',
      id, person, service, identity, holder === person ? null : holder)
  }

  async function remember(person: string, holder: string, service: string, id: string, sign: Offer['sign']): Promise<Account> {
    const app = await connected(holder, id)
    if (app.service !== service) throw unreachable()
    await record(person, holder, service, app.id, app.providerAccountId)
    // The gateway's placeholders say nothing about which account it is.
    const named = app.accountLabel && !/^(?:OAuth Credential|API Key|Custom Credential)$/i.test(app.accountLabel)
    return { id: app.id, service, sign, ...named && { label: app.accountLabel } }
  }

  async function progress(owner: Owner, request: string): ReturnType<ServiceSource['progress']> {
    const row = await db.one<{ service: string; holder: string }>(
      'SELECT service,COALESCE(holder,person) AS holder FROM gateway_signins WHERE request=? AND person=?', request, owner.person)
    const failed = (reason: string) => ({ state: 'failed' as const, reason })
    if (!row) return failed('这次连接已经过期，请重新发起。')
    const response = await as(row.holder, 'GET', '/v1/connection-requests/' + encodeURIComponent(request))
    if (response.status === 404) return failed('这次连接已经过期，请重新发起。')
    const { status, appId, errorCode } = await answer<{ status: string; appId?: string; errorCode?: string }>(response)
    if (status === 'initiated') return { state: 'waiting' }
    if (status === 'connected' && appId) return { state: 'connected', account: await remember(owner.person, row.holder, row.service, appId, 'approve') }
    if (status === 'expired') return failed('授权超时了，请重新发起。')
    return failed(reasons[errorCode ?? ''] ?? '对方没有完成授权，请稍后再试。')
  }

  return {
    async catalog() {
      try {
        const ready = new Set((await applications()).map(item => item.service))
        return [...services.values()].filter(item => item.sign !== 'approve' || ready.has(item.service))
          .map(({ service, label, group, sign, fields }) => ({ service, label, group, sign, ...fields && { fields } }))
      } catch {
        // A gateway that is down offers nothing. The services signed in to directly keep working.
        return []
      }
    },

    async start(owner, service, back, account, another) {
      if (services.get(service)?.sign !== 'approve') throw new SourceProblem('这个服务不能这样连接。')
      const application = (await applications()).find(item => item.service === service)
      if (!application) throw new SourceProblem('这个服务还没有配置好。', 503)
      const home = new URL(application.expectedRedirectUri).origin
      // The approval returns to one address, and only the browser that asked may finish it.
      if (new URL(back).origin !== home) throw new SourceProblem('请从 ' + home + ' 打开本站后再连接。')
      const row = await own(owner, service, another ? undefined : account)
      const path = row ? '/v1/connections/by-id/' + row.id + '/connect' : '/v1/connections/' + service + '/connect'
      const holder = row?.holder ?? owner.person
      const started = await answer<{ authorizationUrl: string; stateHandle: string; connectionRequestId: string }>(
        await as(holder, 'POST', path, {}))
      await db.batch([
        ['DELETE FROM gateway_signins WHERE expires<=unixepoch()'],
        ['INSERT INTO gateway_signins(request,person,holder,session,service,state,expires) VALUES(?,?,?,?,?,?,unixepoch()+600)',
          started.connectionRequestId, owner.person, holder, owner.session ?? null, service, await digest(started.stateHandle)],
      ])
      return { url: started.authorizationUrl, request: started.connectionRequestId }
    },

    progress,

    async paste(owner, service, values, account, another) {
      const item = services.get(service)
      if (!item || item.sign === 'approve') throw new SourceProblem('这个服务不能这样连接。')
      const row = await own(owner, service, another ? undefined : account), holder = row?.holder ?? owner.person
      if (item.sign === 'none') {
        const id = row?.id ?? crypto.randomUUID()
        await record(owner.person, holder, service, id, '')
        return { id, service, sign: item.sign }
      }
      const given: Record<string, string> = {}
      for (const { name } of item.fields ?? []) {
        const value = values[name]
        if (typeof value === 'string' && value.trim() && value.length <= 4096) given[name] = value.trim()
      }
      if ((item.fields ?? []).some(field => !field.optional && !given[field.name])) throw new SourceProblem('请把需要的内容填上。')
      const { apiKey, ...extra } = given
      const path = (row ? '/v1/connections/by-id/' + row.id : '/v1/connections/' + service) + '/connect/'
      const response = item.auth === 'api_key'
        ? await as(holder, 'POST', path + 'api-key', { apiKey, extra })
        : await as(holder, 'POST', path + 'custom-credential', { values: given })
      if (response.status >= 400 && response.status < 500) throw new SourceProblem('没有连上，请检查填的内容后重试。')
      const { id } = await answer<{ id: string }>(response)
      return remember(owner.person, holder, service, id, item.sign)
    },

    async actions(account) {
      const row = await held(account), item = row && services.get(row.service)
      if (!row || !item) throw gone()
      let permissions: Set<string> | undefined
      if (item.sign === 'approve') {
        const granted = (await connected(row.holder, row.id)).scopes
        permissions = new Set((granted?.length ? granted : item.scopes ?? []).flatMap(scope => [scope, ...implies[scope] ?? []]))
      }
      const declared = await answer<Declared[]>(await as(row.holder, 'GET', '/v1/actions?service=' + row.service))
      const known = new Map((item.featured ?? []).map(([name, title, description], rank) => [name, { title, description, rank }]))
      return declared
        .filter(action => actionName.test(action.name) && !item.hidden?.includes(action.name) && (!permissions || permitted(item, action, permissions)))
        .sort((a, b) => (known.get(a.name)?.rank ?? known.size) - (known.get(b.name)?.rank ?? known.size))
        .map((action): Ability => {
          const featured = known.get(action.name)
          return {
            name: action.name, title: featured?.title ?? title(action.name), description: action.description.slice(0, 1000), note: featured?.description,
            inputs: action.inputSchema.type === 'object' ? action.inputSchema : { ...action.inputSchema, type: 'object' },
            reads: action.operationType === 'read' && !action.name.split('.').some(part => changes.test(part)), featured: !!featured,
          }
        })
    },

    async run(account, action, input) {
      const row = await held(account), item = row && services.get(row.service)
      if (!row || !item) return refusal(401, 'sign_in', '这个连接已经不在了，请重新添加。')
      if (!actionName.test(action) || item.hidden?.includes(action)) return refusal(403, 'forbidden', '这个操作没有开放。')
      const response = await as(row.holder, 'POST', '/v1/actions/' + row.service + '.' + action, { input: input ?? {} },
        item.sign === 'none' ? undefined : { 'x-oo-connector-app-id': row.id })
      const bytes = await readBytes(response.body, maxResult)
      if (!bytes) return refusal(502, 'too_large', '返回的内容太多，请缩小查询范围。')
      let body: { data?: unknown; errorCode?: string }
      try { body = JSON.parse(new TextDecoder().decode(bytes)) } catch { return refusal(502, 'failed', '服务没有正常返回。') }
      if (response.ok) return json(body.data ?? null)
      // The gateway's own words may quote the service. Only its code is used.
      const code = body.errorCode ?? '', upstream = object(body.data) ? body.data.status : undefined
      if (code === 'invalid_input') return refusal(400, code, '服务不接受这次填的内容。')
      if (/^(?:oauth_|credential_expired|app_not_found|connection_not_found)/.test(code) || code === 'authorization_failed' && upstream === 401) {
        return refusal(401, 'sign_in', '授权过期了，请重新授权。')
      }
      if (code === 'authorization_failed' || /_(?:blocked|not_allowed)$/.test(code)) return refusal(403, 'forbidden', '这个账号没有权限做这件事。')
      if (code === 'rate_limited') return refusal(502, code, '服务说请求太频繁了，请稍后再试。')
      return refusal(502, 'failed', '服务这次没有成功。')
    },

    async disconnect(account) {
      const row = await held(account), item = row && services.get(row.service)
      if (!row || !item) return
      if (item.sign !== 'none') {
        const response = await as(row.holder, 'GET', '/v1/connections/by-id/' + row.id)
        if (response.status !== 404) {
          const app = await answer<Connected>(response)
          // Taking a grant back at the service ends it for every connection that shares it, such as
          // Gmail and Calendar of one Google account. Only the last one takes it back.
          const family = [...services.values()].filter(other => other.app === item.app).map(other => other.service)
          const shared = await db.one('SELECT 1 AS found FROM gateway_accounts WHERE id<>? AND identity=? AND service IN (SELECT value FROM json_each(?)) LIMIT 1',
            row.id, app.providerAccountId, JSON.stringify(family))
          // The same goes for the Google accounts this site keeps itself, which use the same application.
          const kept = item.app === 'google' && await db.one("SELECT 1 AS found FROM services WHERE owner=? AND source='direct' AND service IN (SELECT value FROM json_each(?)) LIMIT 1",
            row.person, JSON.stringify(ofApp('google')))
          const removed = await call('DELETE', '/api/connections/' + row.service, admin, { connectionName: app.alias, revoke: !!item.app && !shared && !kept })
          if (!removed.ok) throw new SourceProblem('没能断开，请稍后再试。', 502)
          await later(removed)
        }
      }
      await db.run('DELETE FROM gateway_accounts WHERE id=?', row.id)
    },

    async forget(person) {
      // Their own token, and those of temporary accounts merged into theirs.
      const held = (await db.all<{ person: string }>('SELECT person FROM gateway_people WHERE person=? OR heir=?', person, person)).map(row => row.person)
      // Someone who never used the gateway must still be able to delete the account while it is down.
      if (!held.length) return
      // Each approval is taken back at its service first, where the gateway can. The deletion below does not.
      for (const account of await db.all<{ id: string; service: string }>('SELECT id,service FROM gateway_accounts WHERE person=?', person)) {
        await this.disconnect(account).catch(() => {})
      }
      for (const holder of held) {
        const response = await call('DELETE', '/api/scopes/' + await scopeOf(holder), admin)
        // A deletion which is only partly done has already let go of some credentials.
        await later(response)
        if (response.status !== 200) throw unreachable()
      }
      await db.batch([
        ['DELETE FROM gateway_signins WHERE person=?', person], ['DELETE FROM gateway_accounts WHERE person=?', person],
        ['DELETE FROM gateway_people WHERE person IN (SELECT value FROM json_each(?))', JSON.stringify(held)],
      ])
    },

    async returned(request, user) {
      const url = new URL(request.url), states = url.searchParams.getAll('state'), destination = request.headers.get('Sec-Fetch-Dest')
      const denied = () => finish(403, '授权已失效，请用发起连接的浏览器重试。', channel)
      if (request.method !== 'GET' || !user || user.scope || user.preview || states.length !== 1 || states[0].length > 512 ||
        destination && destination !== 'document') return denied()
      // Only the browser session that started it finishes it, once. Someone sent this link cannot put
      // their account into the sender's, and their visit does not use it up.
      const row = await db.one<{ request: string }>('UPDATE gateway_signins SET state=NULL WHERE state=? AND person=? ' +
        'AND (session IS NULL OR session=?) AND expires>unixepoch() RETURNING request', await digest(states[0]), user.id, user.pass)
      if (!row) return denied()
      try {
        // Its page is not shown: the gateway puts nothing on this site's address.
        await call('GET', '/oauth/callback' + url.search)
        const result = await progress({ person: user.id }, row.request)
        return result.state === 'connected' ? finish(200, '授权成功', channel) : finish(400, result.reason ?? '授权没有完成。', channel)
      } catch { return finish(502, '服务未能完成授权，请稍后重试。', channel) }
    },
  }
}
