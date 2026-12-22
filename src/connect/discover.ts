/** From a service's address to an authorization server this site can sign people in at, following the
 * MCP authorization spec: the 401 challenge, RFC 9728, RFC 8414 or OpenID discovery, then a client ID
 * document or RFC 7591 registration. Every address met on the way is written by someone else. */
import { endpoint } from '../connectors'
import { digest, object } from '../http'
import type { Database } from '../platform'
import { Refused, remoteMcp, responseBody, sendRequest, type Sender } from '../remote'
import { vault } from '../vault'
import { SourceProblem } from './source'

/** Only public HTTPS hosts other than this site, no redirects, and nothing that waits for long. */
export function guarded(origin: string, send: Sender = sendRequest): Sender {
  return async (url, options) => {
    if (!endpoint(url, origin)) throw new SourceProblem('对方给出的地址不是公开的 HTTPS 地址。')
    const response = await send(url, { ...options, redirect: 'manual', signal: options.signal ?? AbortSignal.timeout(7500) })
    if (response.status >= 300 && response.status < 400) throw new SourceProblem('这个地址会跳转到别处。请填跳转后的地址。')
    return response
  }
}

async function json(send: Sender, url: string) {
  try {
    const response = await send(url, { headers: { Accept: 'application/json' } })
    if (response.status !== 200) return
    const data: unknown = await responseBody(response, 256 * 1024)
    return object(data) ? data : undefined
  } catch { return }
}

/** What an unauthenticated request is told about where to sign in. */
export async function challengeOf(url: string, send: Sender) {
  try {
    await remoteMcp(url, new Headers(), undefined, {}, send)
  } catch (error) {
    if (error instanceof Refused) return error.challenge
  }
  return ''
}

const quoted = (challenge: string, name: string) => new RegExp('(?:^|[\\s,])' + name + '="([^"]*)"').exec(challenge)?.[1]
const slashless = (path: string) => path.replace(/\/+$/, '')

/** The same origin, and the address at or below the resource. A token must never be asked for another host. */
function covers(resource: unknown, url: string): resource is string {
  if (typeof resource !== 'string' || !endpoint(resource)) return false
  const own = new URL(resource), target = new URL(url)
  return own.origin === target.origin && (slashless(target.pathname) + '/').startsWith(slashless(own.pathname) + '/')
}

const scopeToken = /^[\x21\x23-\x5B\x5D-\x7E]{1,256}$/

export type Server = {
  issuer: string; authorizationUrl: string; tokenUrl: string; revokeUrl?: string; registrationUrl?: string
  methods?: string[]; scopes?: string[]; documents: boolean; iss: boolean
}
export type Found = { resource: string; scopes: string[]; server: Server }

async function serverMetadata(issuer: string, send: Sender): Promise<Server | undefined> {
  const url = new URL(issuer), path = slashless(url.pathname)
  const places = [url.origin + '/.well-known/oauth-authorization-server' + path,
    url.origin + '/.well-known/openid-configuration' + path,
    ...path ? [url.origin + path + '/.well-known/openid-configuration'] : []]
  for (const place of places) {
    const data = await json(send, place)
    // A document naming another issuer is not this server's (RFC 8414 3.3).
    if (!data || data.issuer !== issuer) continue
    const { authorization_endpoint: authorize, token_endpoint: token, revocation_endpoint: revoke, registration_endpoint: register,
      code_challenge_methods_supported: challenges, response_types_supported: types, token_endpoint_auth_methods_supported: methods, scopes_supported: scopes } = data
    if (!endpoint(authorize) || !endpoint(token) || !Array.isArray(challenges) || !challenges.includes('S256') ||
      Array.isArray(types) && !types.includes('code')) return
    // A deployment may ask for consent or offline access there, never have credentials put in the browser.
    const query = new URL(authorize).searchParams
    if (['client_id', 'client_secret', 'redirect_uri', 'state', 'code_challenge', 'access_token', 'refresh_token'].some(key => query.has(key))) return
    const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined
    return {
      issuer, authorizationUrl: authorize, tokenUrl: token,
      ...endpoint(revoke) && { revokeUrl: revoke }, ...endpoint(register) && { registrationUrl: register },
      methods: list(methods), scopes: list(scopes),
      documents: data.client_id_metadata_document_supported === true,
      iss: data.authorization_response_iss_parameter_supported === true,
    }
  }
}

/** Undefined when the address offers no sign-in that follows the spec. A key is then the way in. */
export async function discover(url: string, challenge: string, send: Sender): Promise<Found | undefined> {
  const target = new URL(url), path = slashless(target.pathname)
  const named = quoted(challenge, 'resource_metadata')
  const places = [...named ? [named] : [], target.origin + '/.well-known/oauth-protected-resource' + path,
    ...path ? [target.origin + '/.well-known/oauth-protected-resource'] : []]
  for (const place of places) {
    if (!endpoint(place)) continue
    const data = await json(send, place)
    if (!data || !covers(data.resource, url) || !Array.isArray(data.authorization_servers)) continue
    for (const issuer of data.authorization_servers.slice(0, 3)) {
      if (!endpoint(issuer) || new URL(issuer).search) continue
      const server = await serverMetadata(issuer, send)
      if (!server) continue
      // An address may already name the resource (Railway's does), but only the one we are asking for.
      const named = new URL(server.authorizationUrl).searchParams.getAll('resource')
      if (named.some(value => value !== data.resource)) continue
      const wanted = quoted(challenge, 'scope')?.split(' ') ?? (Array.isArray(data.scopes_supported) ? data.scopes_supported : [])
      const scopes = wanted.filter((item): item is string => typeof item === 'string' && scopeToken.test(item)).slice(0, 128)
      // Without it some servers give no way to renew, and people would approve again every hour.
      if (server.scopes?.includes('offline_access') && !scopes.includes('offline_access')) scopes.push('offline_access')
      return { resource: data.resource, scopes, server }
    }
    return
  }
}

export type Client = { key: string; redirect: string; clientId: string; clientSecret?: string; auth: 'none' | 'client_secret_basic' | 'client_secret_post' }
type Registered = Pick<Client, 'clientId' | 'clientSecret' | 'auth'> & { expires?: number }

const local = (origin: string) => /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin)
export const clientKey = async (issuer: string, origin: string) => 'x' + [...atob(await digest(issuer + '\n' + origin))]
  .slice(0, 16).map(char => char.charCodeAt(0).toString(16).padStart(2, '0')).join('')
/** One callback per authorization server, so an answer from one cannot finish a sign-in at another. */
export const callbackFor = (origin: string, key: string) => origin + '/api/connections/oauth/' + key + '/callback'
export const documentFor = (origin: string, key: string) => origin + '/oauth/clients/' + key + '.json'

/** What an authorization server reads when the client ID is an address. */
export const clientDocument = (origin: string, key: string) => ({
  client_id: documentFor(origin, key), client_name: 'inkFlow', client_uri: origin, logo_uri: origin + '/inkflow.svg',
  redirect_uris: [callbackFor(origin, key)], grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'], token_endpoint_auth_method: 'none',
})

/**
 * The client this whole site uses at one authorization server.
 *
 * A client ID document is preferred, as the spec asks, but only where the server also names itself in
 * its answers. The document is public, so a hostile server could send people to an honest one with it,
 * and only the `iss` check tells the two answers apart.
 */
export async function register(db: Database, cipher: string, server: Server, scopes: string[], origin: string, send: Sender): Promise<Client> {
  const key = await clientKey(server.issuer, origin), redirect = callbackFor(origin, key), box = await vault(cipher)
  const stored = await db.one<{ client: string }>('SELECT client FROM oauth_clients WHERE key=?', key)
  if (stored) {
    const value = await box.open<Registered>(key, stored.client)
    if (!value.expires || value.expires > Date.now() / 1000) return { key, redirect, clientId: value.clientId, clientSecret: value.clientSecret, auth: value.auth }
  }
  let kind = 'document', made: Registered
  const secretless = !server.methods || server.methods.includes('none')
  if (server.documents && server.iss && secretless && origin.startsWith('https:') && !local(origin)) {
    made = { clientId: documentFor(origin, key), auth: 'none' }
  } else {
    if (!server.registrationUrl) throw new SourceProblem('这个服务不接受自动登记，暂时不能一键连接。', 422)
    kind = 'registered'
    const auth = secretless ? 'none' : server.methods!.includes('client_secret_basic') ? 'client_secret_basic' : 'client_secret_post'
    let response: Response, data: unknown
    try {
      response = await send(server.registrationUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          ...clientDocument(origin, key), client_id: undefined, token_endpoint_auth_method: auth,
          application_type: local(origin) ? 'native' : 'web', ...scopes.length && { scope: scopes.join(' ') },
        }),
      })
      data = response.ok ? await responseBody(response, 64 * 1024) : undefined
    } catch (error) {
      if (error instanceof SourceProblem) throw error
      throw new SourceProblem('对方的登记接口没有回应，请稍后再试。', 502)
    }
    // Their words about why are not shown: they are another site's text.
    if (!response.ok || !object(data)) throw new SourceProblem(response.status === 429 ? '对方说请求太频繁，请稍后再试。'
      : '对方不接受这个站点的登记（可能只放行了它认识的应用），暂时不能一键连接。', 422)
    const { client_id: id, client_secret: secret, token_endpoint_auth_method: method, client_secret_expires_at: expires } = data
    if (typeof id !== 'string' || !id || id.length > 1024 || secret !== undefined && (typeof secret !== 'string' || secret.length > 8192)) {
      throw new SourceProblem('对方的登记结果不完整，暂时不能一键连接。', 502)
    }
    const used = method === 'none' || method === 'client_secret_basic' || method === 'client_secret_post' ? method : secret ? 'client_secret_basic' : 'none'
    made = { clientId: id, auth: used, ...used !== 'none' && secret && { clientSecret: secret as string }, ...typeof expires === 'number' && expires > 0 && { expires } }
  }
  // Two people may arrive together. Each sign-in keeps the client it started with, and both stay valid.
  await db.run('INSERT INTO oauth_clients(key,issuer,origin,kind,client) VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,client=excluded.client',
    key, server.issuer, origin, kind, await box.lock(key, made))
  return { key, redirect, clientId: made.clientId, clientSecret: made.clientSecret, auth: made.auth }
}
