/**
 * The accounts this site keeps itself: a service's own hosted MCP address, or any address a person
 * pastes. Sign-ins use the grants, renewal and one-time state of the registered providers.
 */
import { credentials, endpoint, providerError, providerResult } from '../connectors'
import { digest, json, label, object, randomCode } from '../http'
import type { Identity } from '../identity'
import { unwrap } from '../live'
import { finish, oauth, renew } from '../oauth'
import { authorizationUrl, binding, ClientRejected, exchange, revoke, type Provider, type Tokens } from '../oauth-provider'
import { Refused, remoteMcp, responseBody, type Sender } from '../remote'
import type { Services } from '../services'
import { vault } from '../vault'
import { apps, catalog, listedAt, ofApp, type App, type Listed } from './catalog'
import { callbackFor, challengeOf, discover, guarded, register, type Client, type Found } from './discover'
import { SourceProblem, type Ability, type Account, type Owner, type ServiceSource } from './source'

type Scheme = 'Authorization' | 'X-API-Key' | 'bare'
/** `app` marks a provider whose client secret comes from the site's settings, never from the account.
 * `fresh` is an account whose first sign-in is not finished, `who` what the service has said about it so far
 * and `identity` what that adds up to. */
type Config = {
  url: string; kind: 'mcp' | 'api'; token?: string; header?: Scheme; provider?: Provider; app?: App
  fresh?: boolean; who?: Who; identity?: string
}
/** Who signed in, and in which workspace or organization, where the service keeps several apart. */
type Who = { person?: string; place?: string }
type Row = {
  id: string; owner: string; service: string; config: string; grant_id: string | null; name: string; label: string | null
  request: string | null
  outcome: number; reason: string | null; expires: number
}
export type Identified =
  | { state: 'connected'; account: Account }
  | { state: 'approve'; url: string; request: string }
  | { state: 'key'; message: string }
  | { state: 'preview'; preview: string; name: string }

const channel = 'inkflow:service'
const later = () => Math.floor(Date.now() / 1000) + 600
const over = (row: Row) => row.expires <= Math.floor(Date.now() / 1000)

function headersFor(token?: string, scheme: Scheme = 'Authorization') {
  const headers = credentials({ token, header: scheme === 'X-API-Key' ? 'X-API-Key' : 'Authorization' })
  if (token && scheme === 'bare') headers.set('Authorization', token)
  return headers
}
/** A diagnostic or hostile service may repeat the key it was sent, where other people would read it. */
const echoes = (data: unknown, token?: string) => !!token && JSON.stringify(data).includes(JSON.stringify(token).slice(1, -1))
const schemes = (key?: string): (Scheme | undefined)[] => key ? ['Authorization', 'X-API-Key', 'bare'] : [undefined]
const unreachable = (error: unknown) => error instanceof TypeError || ['TimeoutError', 'AbortError'].includes((error as Error).name)

/** A short name from the host, such as `dingtalk` for mcp-gw.dingtalk.com. It starts operation names. */
function nameFor(url: string) {
  const parts = new URL(url).hostname.split('.')
  const main = parts.length > 2 && /^(?:com?|net|org)$/.test(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2]
  return (main.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+/, '') || 'service').slice(0, 30)
}

const spoken = (name: string) => { const words = name.replace(/[_.-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim(); return words.charAt(0).toUpperCase() + words.slice(1) }

const idToken = (answer: Record<string, unknown>) => {
  try {
    const claims: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(String(answer.id_token).split('.')[1].replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))))
    return object(claims) ? claims : {}
  } catch { return {} /* Most give none. */ }
}
const first = (...values: unknown[]) => label(values.find(value => typeof value === 'string' && value || typeof value === 'number'), 200)

/** Which account was approved, when the answer to the code exchange happens to say. */
function whose(answer: Record<string, unknown>) {
  const id = idToken(answer)
  return label(id.email, 80) ?? label(answer.email, 80) ?? label(answer.workspace_name, 80)
}
/** The parts of the same answer which tell accounts apart. A name is never one of them. */
function told(answer: Record<string, unknown>): Who {
  const id = idToken(answer)
  return { person: first(id.sub, id.email, answer.email), place: first(answer.workspace_id, answer.workspace_name, answer.team_id) }
}
/** Only a person who is known apart, wherever they are, makes two sign-ins comparable. */
const identified = ({ person, place }: Who) => person ? JSON.stringify([person, place ?? '']) : undefined

/** Asks the service to take tokens back. False while it cannot hear: a refusal is as good as done. */
export async function heard(send: Sender, provider: Provider, tokens: Tokens) {
  let unheard = false
  await revoke(async (url, options) => {
    try {
      const response = await send(url, options)
      if (response.status >= 500 || response.status === 429) unheard = true
      return response
    } catch (error) {
      // An address this site will not call stays that way. Anything else may pass.
      if (!(error instanceof SourceProblem)) unheard = true
      throw error
    }
  }, provider, tokens)
  return !unheard
}

export function direct(services: Services, origin: string, transport?: Sender) {
  const db = services.db!, cipher = services.cipher!, send = guarded(origin, transport)
  const box = () => vault(cipher)
  const find = (id: string) => db.one<Row>('SELECT * FROM direct_accounts WHERE id=?', id)
  const open = async (row: Row) => (await box()).open<Config>(row.id, row.config)
  const described = (row: Row, config: Config): Account => ({
    id: row.id, service: row.service, name: row.name, host: new URL(config.url).hostname, label: row.label ?? undefined,
    sign: config.provider ? 'approve' : config.token ? 'paste' : 'none',
  })
  const own = async (id: string) => {
    const row = await find(id)
    if (!row) throw new SourceProblem('这个账号已经删除。', 404)
    return { row, config: await open(row) }
  }
  // A grant of one of these accounts is named after it, and its provider is what discovery found then.
  const discovered = async (id: string) => {
    const row = id.startsWith('s-') ? await find(id.slice(2)) : null
    if (!row) return
    const { provider, app } = await open(row)
    if (!app) return provider
    // The application as it is set up now, so that a new secret works for old accounts.
    const held = services.apps?.[app]
    return held && provider && { ...provider, clientId: held.id, clientSecret: held.secret }
  }
  const grants = () => oauth({ db, cipher, config: services.oauth, origin, send, found: discovered })

  /** What a request to this account carries, or the answer to give instead. */
  async function entry(row: Row, config: Config) {
    if (!config.provider) return { headers: headersFor(config.token, config.header), send, token: config.token, rejected: () => false }
    if (!row.grant_id) return renew()
    const grant = await grants().access(row.owner, row.grant_id, config.url)
    return grant instanceof Response ? grant : { headers: headersFor(grant.token), send: grant.send, token: grant.token, rejected: grant.rejected }
  }

  async function tools(row: Row, config: Config) {
    const way = await entry(row, config)
    if (way instanceof Response) throw new SourceProblem('这个账号需要重新授权。', way.status)
    try {
      const list = await remoteMcp(config.url, way.headers, undefined, {}, way.send) as { tools: unknown[] }
      if (echoes(list, way.token)) throw new SourceProblem('这个服务把密钥原样返回了，不能接入。', 502)
      return list
    } catch (error) {
      if (error instanceof SourceProblem) throw error
      if (error instanceof Refused && error.status === 401) throw new SourceProblem('这个账号需要重新授权。', 401)
      throw new SourceProblem('没有读到能做的事，请稍后点「更新清单」。', 502)
    }
  }

  /** A digest of the address, so connecting one place again renews the same account. A further account
   * of that place takes its own. */
  async function place(owner: string, url: string, id: string) {
    const address = await digest(new URL(url).href)
    return await db.one('SELECT 1 AS found FROM direct_accounts WHERE owner=? AND address=?', owner, address) ? address + '#' + id : address
  }

  async function save(owner: string, url: string, known: Row | null, service: string, name: string, config: Config) {
    const id = known?.id ?? crypto.randomUUID(), sealed = await (await box()).lock(id, config)
    if (known) {
      if (known.grant_id && !config.provider) await db.run('DELETE FROM oauth_grants WHERE id=? AND owner=?', known.grant_id, owner)
      await db.run('UPDATE direct_accounts SET config=?,name=?,ready=1 WHERE id=?', sealed, name, id)
    } else {
      await db.run('INSERT INTO direct_accounts(id,owner,service,address,config,name,ready,expires) VALUES(?,?,?,?,?,?,1,unixepoch())',
        id, owner, service, await place(owner, url, id), sealed, name)
    }
    return described((await find(id))!, config)
  }
  const at = async (owner: string, url: string) =>
    db.one<Row>('SELECT * FROM direct_accounts WHERE owner=? AND address=?', owner, await digest(new URL(url).href))

  /** The site's own application for a listed service, when it has one that is registered for it. */
  const registered = (item: Listed | undefined) => {
    const held = item?.app && services.apps?.[item.app]
    return held && (!held.services || held.services.includes(item.service)) ? held : undefined
  }

  /** How to sign in at an address: with the site's own application where the server registers nobody,
   * and otherwise as the MCP authorization spec lays out. */
  async function signIn(url: string, listed: Listed | undefined, challenge?: string): Promise<{ found: Found; client: Client }> {
    if (listed?.app) {
      const held = registered(listed)
      if (!held) throw new SourceProblem('这个站点还没有登记 ' + listed.label + ' 要用的应用，暂时连不了。', 422)
      return {
        found: { resource: listed.url, scopes: listed.scopes!, server: { ...apps[listed.app], documents: false, iss: true } },
        client: { key: 'app:' + listed.app, redirect: callbackFor(origin, listed.app), clientId: held.id, clientSecret: held.secret, auth: 'client_secret_post' },
      }
    }
    const found = await discover(url, challenge ?? await challengeOf(url, send), send)
    if (!found) throw new SourceProblem('这个服务不能跳转授权。', 422)
    return { found, client: await register(db, cipher, found.server, found.scopes, origin, send) }
  }

  /** Starts an approval. The account row exists from here on, so it keeps one id however often it is renewed. */
  async function begin(owner: Owner, url: string, known: Row | null, service: string, name: string, challenge?: string) {
    const listed = listedAt(url), { found, client } = await signIn(url, listed, challenge)
    const id = known?.id ?? crypto.randomUUID(), request = randomCode(), state = randomCode(), key = await digest(state), verifier = randomCode()
    await db.run('DELETE FROM direct_accounts WHERE ready=0 AND expires<=unixepoch()')
    if (known) await db.run('UPDATE direct_accounts SET request=?,outcome=0,reason=NULL,expires=? WHERE id=?', request, later(), id)
    else {
      await db.run('INSERT INTO direct_accounts(id,owner,service,address,config,name,request,expires) VALUES(?,?,?,?,?,?,?,?)',
        id, owner.person, service, await place(owner.person, url, id), await (await box()).lock(id, { url, kind: 'mcp', fresh: true }), name, request, later())
    }
    const { issuer, tokenUrl, revokeUrl } = found.server
    const authorize = new URL(found.server.authorizationUrl)
    // OpenID Connect gives offline access only with consent, and some servers hold to that.
    if (found.scopes.includes('offline_access')) authorize.searchParams.set('prompt', 'consent')
    const provider: Provider = {
      id: 's-' + id, label: name, origin, issuer, authorizationUrl: authorize.href, tokenUrl, revokeUrl, resource: url,
      resourceIndicator: true, indicator: found.resource, scopes: found.scopes, redirect: client.redirect, discovered: true,
      clientId: client.clientId, clientSecret: client.clientSecret, auth: client.auth,
    }
    // What the callback may do is fixed now: which server, which client, and whether it must name itself.
    const payload = await (await box()).lock(key, { verifier, account: id, request, provider, named: found.server.iss, app: listed?.app })
    await db.batch([
      ['DELETE FROM oauth_pending WHERE expires<=unixepoch()'],
      ['INSERT OR REPLACE INTO oauth_pending(digest,session,provider,origin,payload,expires) VALUES(?,?,?,?,?,unixepoch()+600)',
        key, owner.session ?? '', client.key, origin, payload],
    ])
    return { url: await authorizationUrl(provider, state, verifier), request }
  }

  async function callback(req: Request, user: Identity, client: string) {
    const url = new URL(req.url), params = url.searchParams, state = params.get('state')
    const answer = (status: number, message: string) => finish(status, message, channel)
    const denied = () => answer(403, '这次授权已经失效。请回到原来的浏览器再点一次。')
    if (!state || !/^[a-zA-Z0-9_-]{43}$/.test(state) || params.getAll('state').length !== 1 ||
      req.headers.has('Sec-Fetch-Dest') && req.headers.get('Sec-Fetch-Dest') !== 'document') return denied()
    const key = await digest(state)
    // Consumed before the service is contacted, so a repeated callback can never redeem a code twice.
    const pending = await db.one<{ payload: string }>(
      'DELETE FROM oauth_pending WHERE digest=? AND session=? AND provider=? AND origin=? AND expires>unixepoch() RETURNING payload',
      key, user.pass, client, url.origin)
    if (!pending) return denied()
    const proof = await (await box()).open<{ verifier: string; account: string; request: string; provider: Provider; named: boolean; app?: App }>(key, pending.payload)
    const { provider, app } = proof, issuers = params.getAll('iss')
    // RFC 9207: a wrong name, or a missing one from a server which promised it, ends here unread.
    if (issuers.length > 1 || (issuers.length ? issuers[0] !== provider.issuer : proof.named) || provider.redirect !== url.origin + url.pathname) return denied()
    const row = await db.one<Row>('SELECT * FROM direct_accounts WHERE id=? AND owner=? AND request=?', proof.account, user.id, proof.request)
    if (!row) return denied()
    const fail = async (status: number, message: string) => {
      await db.run('UPDATE direct_accounts SET outcome=-1,reason=? WHERE id=?', message, row.id)
      return answer(status, message)
    }
    if (params.has('error')) return fail(400, '对方没有完成授权。需要的话请再点一次。')
    const code = params.get('code')
    if (!code || code.length > 8192 || params.getAll('code').length !== 1) return denied()
    let result: Awaited<ReturnType<typeof exchange>>
    try {
      result = await exchange(send, provider, { code, verifier: proof.verifier })
    } catch (error) {
      if (!(error instanceof ClientRejected)) return fail(502, '对方没有给出访问凭证，请稍后再试。')
      if (app) return fail(502, '对方不接受这个站点登记的应用。请让部署这个站点的人核对应用的密钥。')
      await db.run('DELETE FROM oauth_clients WHERE key=?', client)
      return fail(502, '对方不认识之前的登记了。请再点一次，会重新登记。')
    }
    if (!result) return fail(502, '对方没有接受这次授权，请再试一次。')
    // Google lets people untick single permissions. An account with some missing would fail later, piece by piece.
    const granted = typeof result.answer.scope === 'string' ? result.answer.scope.split(' ') : undefined
    if (app && granted && provider.scopes.some(scope => scope.startsWith('https:') && !granted.includes(scope))) {
      return fail(400, '刚才在 Google 页面上有权限没有勾选。请再点一次，在 Google 页面勾上全部权限后继续。')
    }
    const held = await db.one<{ id: string }>('SELECT id FROM oauth_grants WHERE owner=? AND provider=?', user.id, provider.id)
    const grant = held?.id ?? crypto.randomUUID(), sealed = await (await box()).lock(grant, result.tokens)
    await db.run('INSERT INTO oauth_grants(id,owner,provider,binding,credentials,expires,renewable) VALUES(?,?,?,?,?,?,?) ' +
      'ON CONFLICT(owner,provider) DO UPDATE SET binding=excluded.binding,credentials=excluded.credentials,expires=excluded.expires,renewable=excluded.renewable,refreshing=0',
    grant, user.id, provider.id, await binding(provider), sealed, result.expires, result.tokens.refresh ? 1 : 0)
    await db.run('UPDATE direct_accounts SET config=?,grant_id=?,outcome=1,ready=1,reason=NULL,label=COALESCE(?,label) WHERE id=?',
      await (await box()).lock(row.id, {
        url: provider.resource, kind: 'mcp', app, provider: app ? { ...provider, clientSecret: undefined } : provider,
        fresh: (await open(row)).fresh, who: told(result.answer),
      } satisfies Config),
      grant, whose(result.answer) ?? null, row.id)
    return answer(200, '授权成功')
  }

  /** Asks the service who signed in, when it has a read-only tool which plainly answers that. */
  async function introduce(row: Row, config: Config) {
    try {
      const { tools: list } = await tools(row, config)
      const tool = list.filter(object).find(item => typeof item.name === 'string' && /^(?:[a-z]+[-_])?(?:get[-_](?:me|self|current[-_]user|viewer|authenticated[-_]user)|who[-_]?am[-_]?i)$/i.test(item.name) &&
        object(item.annotations) && item.annotations.readOnlyHint === true && !(object(item.inputSchema) && Array.isArray(item.inputSchema.required) && item.inputSchema.required.length))
      const way = tool && await entry(row, config)
      if (!way || way instanceof Response) return
      const data = unwrap(await remoteMcp(config.url, way.headers, tool.name as string, {}, way.send), 'MCP')
      const whole = object(data) ? data : {}, found = object(whole.user) ? whole.user : whole
      const place = [whole.workspace, whole.organization, found.workspace, found.organization].find(object)
      return {
        label: label(found.email, 80) ?? label(found.login, 80) ?? label(found.name, 80),
        who: { person: first(found.id, found.email, found.login), place: first(place?.id, place?.name) } as Who,
      }
    } catch { return }
  }

  /** The account already there for the same sign-in, when the service says enough to be sure. */
  async function twin(row: Row, config: Config) {
    const others = await db.all<Row>('SELECT * FROM direct_accounts WHERE owner=? AND service=? AND id<>? AND ready=1', row.owner, row.service, row.id)
    for (const other of others) {
      const held = await open(other)
      if (held.url === config.url && held.identity === config.identity) return other
    }
  }

  /** The same account signed in a second time: the one already there takes the new sign-in and keeps its
   * id, so documents and ticks go on working. The older approval is not revoked, which could end the new one. */
  async function join(old: Row, row: Row, config: Config) {
    const provider = { ...config.provider!, id: 's-' + old.id }, waits = 'EXISTS(SELECT 1 FROM direct_accounts WHERE id=?)'
    // The same approval may be asked about twice at once, so everything is done only while the new row is there.
    await db.batch([
      ['DELETE FROM oauth_grants WHERE owner=? AND provider=? AND ' + waits, old.owner, provider.id, row.id],
      ['UPDATE oauth_grants SET provider=?,binding=? WHERE id=? AND owner=? AND ' + waits, provider.id, await binding(provider), row.grant_id, row.owner, row.id],
      // The request too, so that asking about this approval again still finds its account.
      ['UPDATE direct_accounts SET config=?,grant_id=?,request=?,outcome=1,ready=1,reason=NULL,label=COALESCE(?,label) WHERE id=? AND ' + waits,
        await (await box()).lock(old.id, { ...config, provider }), row.grant_id, row.request, row.label, old.id, row.id],
      ['DELETE FROM direct_accounts WHERE id=?', row.id],
    ])
    const kept = (await find(old.id))!
    return described(kept, await open(kept))
  }

  /** `into` is the account to write to: by default the one at this address, and none for a further one. */
  async function address(owner: Owner, url: string, key: string | undefined, name?: string, into?: Row | null): Promise<Identified> {
    if (!endpoint(url, origin)) throw new SourceProblem('请填一个 https:// 开头的公开地址。')
    const listed = listedAt(url)
    const known = into === undefined ? await at(owner.person, url) : into
    const service = known?.service ?? listed?.service ?? nameFor(url)
    if (listed && registered(listed)) {
      if (key) throw new SourceProblem('这个服务要在授权页上同意，不用密钥。')
      return { state: 'approve', ...await begin(owner, listed.url, known, service, known?.name ?? listed.label) }
    }
    // Google's servers list their tools to anyone, so without the application, or unlisted, one would look
    // open and then refuse every call.
    if (listed?.app || /mcp\.googleapis\.com$/.test(new URL(url).hostname)) throw new SourceProblem('这个 Google 服务还不能连接。')
    let challenge: string | undefined
    for (const scheme of schemes(key)) {
      try {
        const found = await remoteMcp(url, headersFor(key, scheme), undefined, {}, send) as { serverInfo?: unknown }
        if (echoes(found, key)) throw new SourceProblem('这个服务把密钥原样返回了，不能接入。')
        const info = object(found.serverInfo) ? found.serverInfo : {}
        const title = known?.name ?? listed?.label ?? label(info.title, 40) ?? label(info.name, 40) ?? spoken(nameFor(url))
        return { state: 'connected', account: await save(owner.person, url, known, service, title, { url, kind: 'mcp', token: key, header: scheme }) }
      } catch (error) {
        if (error instanceof SourceProblem) throw error
        if (unreachable(error)) throw new SourceProblem('连不上这个地址。请检查有没有抄错。', 502)
        if (error instanceof Refused && (error.status === 401 || error.status === 403)) { challenge = error.challenge; continue }
        // It answers, but not as an MCP server. It may be a plain interface.
        challenge = undefined
        break
      }
    }
    if (challenge !== undefined) {
      if (key) throw new SourceProblem('对方不接受这个密钥。请检查有没有抄全，或者重新生成一个。', 401)
      try {
        const title = known?.name ?? listed?.label ?? spoken(nameFor(url))
        return { state: 'approve', ...await begin(owner, url, known, service, title, challenge) }
      } catch (error) {
        if (!(error instanceof SourceProblem) || error.status !== 422) throw error
        return { state: 'key', message: error.message + '可以改用密钥：到它的设置页生成一个，贴在下面。' }
      }
    }
    for (const scheme of schemes(key)) {
      let response: Response
      try {
        response = await send(url, { headers: headersFor(key, scheme) })
      } catch (error) {
        throw error instanceof SourceProblem ? error : new SourceProblem('连不上这个地址。请检查有没有抄错。', 502)
      }
      if (response.status === 401 || response.status === 403) continue
      if (!response.ok) throw new SourceProblem(response.status === 404 ? '这个地址上没有东西（404）。请检查有没有抄全。' : '这个地址返回了错误（' + response.status + '）。')
      if (response.headers.get('Content-Type')?.includes('html')) throw new SourceProblem('这个地址打开是一个网页，不是接口。请找服务提供的 MCP 地址或接口地址。')
      let data: unknown
      try { data = await responseBody(response) } catch { throw new SourceProblem('这个地址返回的不是 JSON 数据，认不出来。') }
      if (echoes(data, key)) throw new SourceProblem('这个接口把密钥原样返回了，不能接入。')
      const title = known?.name ?? spoken(nameFor(url))
      if (!name) return { state: 'preview', preview: JSON.stringify(data, null, 2).slice(0, 1500), name: title }
      return { state: 'connected', account: await save(owner.person, url, known, service, name, { url, kind: 'api', token: key, header: scheme }) }
    }
    if (key) throw new SourceProblem('对方不接受这个密钥。请检查有没有抄全，或者重新生成一个。', 401)
    return { state: 'key', message: '这个地址需要密钥，贴在下面。' }
  }

  /** Withdraws the approval at the service, where it offers that. It throws while the service cannot hear,
   * so that nothing is thrown away and the panel asks again later. A refusal is as good as done. */
  async function withdraw(row: Row) {
    const grant = await db.one<{ id: string; provider: string; binding: string; credentials: string }>(
      'SELECT id,provider,binding,credentials FROM oauth_grants WHERE id=? AND owner=?', row.grant_id, row.owner)
    const provider = grant && await discovered(grant.provider)
    if (!grant || !provider || grant.binding !== await binding(provider)) return
    if (!await heard(send, provider, await (await box()).open<Tokens>(grant.id, grant.credentials))) {
      throw new SourceProblem('对方暂时没有回应，稍后会自动再试。', 502)
    }
  }

  /** Whether revoking this account could end another one: of the same person, or of the same sign-in. */
  const shares = async (row: Row, app: App) => !!await db.one(
    'SELECT 1 AS found FROM direct_accounts WHERE id<>?1 AND ready=1 AND service IN (SELECT value FROM json_each(?2)) AND (owner=?3 OR label=?4) ' +
    "UNION ALL SELECT 1 FROM services WHERE owner=?3 AND source='gateway' AND service LIKE ?5 LIMIT 1",
    row.id, JSON.stringify(ofApp(app)), row.owner, row.label, app + '%')

  return {
    async catalog() {
      return catalog.filter(item => !item.app || registered(item)).map(({ service, label }) => ({ service, label, sign: 'approve' as const }))
    },

    async start(owner: Owner, service: string, _back: string, account?: Account, another?: boolean) {
      if (account) {
        const { row, config } = await own(account.id)
        return begin(owner, config.url, another ? null : row, row.service, row.name)
      }
      const listed = catalog.find(item => item.service === service)
      if (!listed) throw new SourceProblem('没有这个服务。', 404)
      return begin(owner, listed.url, await at(owner.person, listed.url), service, listed.label)
    },

    async progress(owner: Owner, request: string) {
      const row = await db.one<Row>('SELECT * FROM direct_accounts WHERE owner=? AND request=?', owner.person, request)
      if (!row || !row.outcome && over(row)) return { state: 'failed' as const, reason: '这次授权过期了，请再点一次。' }
      if (row.outcome < 0) return { state: 'failed' as const, reason: row.reason ?? undefined }
      if (!row.outcome) return { state: 'waiting' as const }
      const config = await open(row)
      const self = !row.label || !config.who?.person ? await introduce(row, config) : undefined
      if (!row.label && self?.label) {
        row.label = self.label
        await db.run('UPDATE direct_accounts SET label=? WHERE id=?', row.label, row.id)
      }
      const fresh = config.fresh
      config.identity = identified({ person: config.who?.person ?? self?.who.person, place: config.who?.place ?? self?.who.place }) ?? config.identity
      config.fresh = undefined
      const old = fresh && config.identity ? await twin(row, config) : undefined
      if (old) return { state: 'connected' as const, account: await join(old, row, config) }
      await db.run('UPDATE direct_accounts SET config=? WHERE id=?', await (await box()).lock(row.id, config), row.id)
      return { state: 'connected' as const, account: described(row, config) }
    },

    /** Only a new key for an account that already exists. A first key arrives with its address. */
    async paste(owner: Owner, _service: string, values: Record<string, string>, account?: Account, another?: boolean) {
      if (!account || !values.key) throw new SourceProblem('请填写密钥。')
      const { row, config } = await own(account.id)
      // The same key pasted as a further account is the account which already has it.
      if (another) {
        for (const other of await db.all<Row>('SELECT * FROM direct_accounts WHERE owner=? AND service=? AND ready=1', row.owner, row.service)) {
          const held = await open(other)
          if (held.url === config.url && held.token === values.key) return described(other, held)
        }
      }
      const result = await address(owner, config.url, values.key, row.name, another ? null : row)
      if (result.state !== 'connected') throw new SourceProblem('对方不接受这个密钥。', 401)
      return result.account
    },

    async actions({ id }: Account): Promise<Ability[]> {
      const { row, config } = await own(id)
      if (config.kind === 'api') return [{ name: 'get', title: '读取数据', description: '', inputs: { type: 'object' }, reads: true }]
      const { tools: list } = await tools(row, config)
      const listed = listedAt(config.url)
      const common = new Map((listed?.featured ?? []).map(([name, title, description], rank) => [name, { title, description, rank }]))
      return list.filter(object).filter(tool => typeof tool.name === 'string')
        // What the account was never allowed to do is not offered.
        .filter(tool => !listed?.readsOnly || object(tool.annotations) && tool.annotations.readOnlyHint === true)
        .map(tool => {
          // Everything here is the service's own text. It is only ever shown.
          const hints = object(tool.annotations) ? tool.annotations : {}
          const name = tool.name as string, known = common.get(name)
          return {
            name, title: known?.title ?? label(tool.title, 80) ?? label(hints.title, 80) ?? spoken(name).slice(0, 80),
            description: typeof tool.description === 'string' ? tool.description : '', note: known?.description, inputs: tool.inputSchema,
            reads: hints.readOnlyHint === true, writes: hints.readOnlyHint === false || hints.destructiveHint === true, featured: !!known,
          }
        })
        .sort((a, b) => (common.get(a.name)?.rank ?? common.size) - (common.get(b.name)?.rank ?? common.size))
    },

    async run({ id }: Account, action: string, input: unknown) {
      const { row, config } = await own(id)
      const way = await entry(row, config)
      if (way instanceof Response) return way
      try {
        let data: unknown
        if (config.kind === 'api') {
          const response = await way.send(config.url, { headers: way.headers })
          if (response.status === 401) return renew()
          data = await responseBody(response)
        } else data = unwrap(await remoteMcp(config.url, way.headers, action, input, way.send), 'MCP')
        return providerResult(data ?? null, way.token)
      } catch (error) {
        if (way.rejected() || error instanceof Refused && error.status === 401) return renew()
        return error instanceof Refused && error.status === 403 ? json({ error: 'forbidden' }, 403) : providerError()
      }
    },

    async disconnect({ id }: Account) {
      const row = await find(id)
      if (!row) return
      if (row.grant_id) {
        // Google takes back everything an application holds for one person at once, so only the last
        // connection using it asks for that.
        const app = catalog.find(item => item.service === row.service)?.app
        if (!(app && await shares(row, app))) await withdraw(row)
        await db.run('DELETE FROM oauth_grants WHERE id=? AND owner=?', row.grant_id, row.owner)
      }
      await db.run('DELETE FROM direct_accounts WHERE id=?', id)
    },

    address, callback, discovered,
  } satisfies ServiceSource & Record<string, unknown>
}
