import { parseUrl } from './address'
import { authorization, editable, issue, type Identity } from './identity'
import { digest, forbidden, invalid, json, label, missing, payload, randomCode } from './http'
import type { Database } from './platform'

/** Agents sign in through the owner's browser. The CLI polls with a device code, MCP clients use OAuth with PKCE. */
const lifetime = 600
// No vowels or lookalikes: the code is read from a terminal and compared by eye.
const alphabet = 'BCDFGHJKLMNPQRSTVWXZ'
type Pending = { digest: string; code: string; label: string; redirect: string | null; state: string | null }

function shortCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  const letters = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('')
  return letters.slice(0, 4) + '-' + letters.slice(4)
}

async function begin(db: Database, name: string, oauth?: { redirect: string; challenge: string; state: string | null }) {
  await db.run('DELETE FROM agent_logins WHERE expires<=unixepoch()')
  const secret = randomCode(), code = shortCode()
  await db.run('INSERT INTO agent_logins(digest,code,label,redirect,challenge,state,expires) VALUES(?,?,?,?,?,?,unixepoch()+?)',
    await digest(secret), code, name, oauth?.redirect ?? null, oauth?.challenge ?? null, oauth?.state ?? null, lifetime)
  return { secret, code }
}

/** An approval works once. Deleting the row first stops two callers from both receiving a token. */
async function collect(db: Database, secret: string, oauth?: { redirect: string; challenge: string }) {
  const login = await db.one<{ person: string; workspace: string; label: string }>(
    'DELETE FROM agent_logins WHERE digest=? AND person IS NOT NULL AND expires>unixepoch() AND redirect IS ? AND challenge IS ? RETURNING person,workspace,label',
    await digest(secret), oauth?.redirect ?? null, oauth?.challenge ?? null)
  if (!login) return null
  // Membership may have changed while the program was waiting.
  const member = await db.one<{ role: string }>('SELECT role FROM members WHERE person=? AND workspace=?', login.person, login.workspace)
  if (!member) return null
  const pass = await issue(login.person, 'agent', login.label, login.workspace)
  await db.run(...pass.command)
  return { token: pass.code, seconds: pass.lifetime, workspace: login.workspace }
}

/** /api/agent-login: start, inspect, approve, refuse and collect. */
export async function agentLogin(req: Request, db: Database, user: Identity | null, step?: string) {
  const origin = new URL(req.url).origin
  const body = req.method === 'POST' ? await payload(req) : {}
  if (req.method === 'POST' && !step) {
    const started = await begin(db, label(body.name) ?? '命令行助手')
    return json({ device: started.secret, code: started.code, url: origin + '/#agent=' + started.code, seconds: lifetime, interval: 2 }, 201)
  }
  if (req.method === 'POST' && step === 'token') {
    if (typeof body.device !== 'string' || body.device.length !== 43) return invalid()
    const granted = await collect(db, body.device)
    if (granted) return json(granted)
    const waiting = await db.one('SELECT code FROM agent_logins WHERE digest=? AND person IS NULL AND expires>unixepoch()', await digest(body.device))
    return waiting ? json({ pending: true }, 202) : missing()
  }
  // Only a person in a browser may decide. An agent credential cannot approve another agent.
  if (!user || user.scope) return forbidden()
  const code = step === undefined ? new URL(req.url).searchParams.get('code') : body.code
  if (typeof code !== 'string') return invalid()
  const login = await db.one<Pending>('SELECT digest,code,label,redirect,state FROM agent_logins WHERE code=? AND person IS NULL AND expires>unixepoch()', code)
  if (!login) return missing()
  if (req.method === 'GET') return json({ code: login.code, name: login.label, site: login.redirect && destination(login.redirect) })
  if (req.method !== 'POST' || step !== 'approve' && step !== 'refuse') return missing()
  if (step === 'refuse') {
    await db.run('DELETE FROM agent_logins WHERE digest=?', login.digest)
    return json({ redirect: login.redirect && finish(login, { error: 'access_denied' }, origin) })
  }
  const space = await authorization(db, user, 'workspace', String(body.workspace ?? ''))
  if (!editable(space?.role)) return forbidden()
  // OAuth hands a fresh code to the client's address, so the one shown on screen never works as a credential.
  const secret = login.redirect ? randomCode() : undefined
  const changed = await db.run('UPDATE agent_logins SET person=?,workspace=?,digest=COALESCE(?,digest) WHERE digest=? AND person IS NULL',
    user.id, body.workspace as string, secret ? await digest(secret) : null, login.digest)
  if (!changed) return missing()
  return json({ redirect: login.redirect && finish(login, { code: secret! }, origin) })
}

function destination(redirect: string) {
  const url = new URL(redirect)
  if (url.protocol === 'http:') return '本机程序'
  return url.protocol === 'https:' ? url.host : url.protocol + '//' + url.host
}

function finish({ redirect, state }: Pending, result: Record<string, string>, origin: string) {
  const url = new URL(redirect!)
  for (const [key, value] of Object.entries(result)) url.searchParams.set(key, value)
  if (state) url.searchParams.set('state', state)
  url.searchParams.set('iss', origin)
  return url.href
}

const encodeClient = (value: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
function decodeClient(id: string | null) {
  try {
    const bytes = Uint8Array.from(atob(id!.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
    const { name, redirects } = JSON.parse(new TextDecoder().decode(bytes))
    return label(name) && Array.isArray(redirects) && redirects.every(callback) ? { name: label(name)!, redirects: redirects as string[] } : null
  } catch { return null }
}
// Schemes a browser would execute, or which reach local files, never receive a sign-in.
const unsafe = ['javascript:', 'data:', 'file:', 'blob:', 'vbscript:', 'about:', 'view-source:', 'ftp:', 'ws:', 'wss:']
/** HTTPS, a program listening on this computer, or an installed app's own scheme. */
function callback(value: unknown): value is string {
  const url = typeof value === 'string' && value.length <= 1024 ? parseUrl(value) : null
  return !!url && !url.hash && !url.username && !url.password &&
    (url.protocol === 'http:' ? ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) : !unsafe.includes(url.protocol))
}
// A local client picks a free port each time it signs in.
function registered(allowed: string[], wanted: string) {
  const url = new URL(wanted)
  return allowed.some(item => {
    if (item === wanted) return true
    const known = new URL(item)
    return known.protocol === 'http:' && known.hostname === url.hostname && known.pathname === url.pathname && known.search === url.search
  })
}
const problem = (error: string, status = 400) => json({ error }, status)

export function oauthMetadata(origin: string, path: string) {
  if (/^\/\.well-known\/oauth-protected-resource(?:\/mcp)?$/.test(path)) {
    return json({ resource: origin + '/mcp', authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'inkFlow', resource_documentation: origin + '/llms.txt' })
  }
  if (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/oauth-authorization-server/mcp') return json({
    issuer: origin, authorization_endpoint: origin + '/oauth/authorize', token_endpoint: origin + '/oauth/token',
    registration_endpoint: origin + '/oauth/register', response_types_supported: ['code'], response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code'], token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true,
  })
}

/** OAuth 2.1 for MCP clients. Client IDs carry their own registration, so nothing is stored before a person approves. */
export async function oauthServer(req: Request, db: Database, path: string) {
  const url = new URL(req.url), { origin } = url
  if (path === '/oauth/register' && req.method === 'POST') {
    const body = await payload(req), redirects = body.redirect_uris
    if (!Array.isArray(redirects) || !redirects.length || redirects.length > 8 || !redirects.every(callback)) return problem('invalid_redirect_uri')
    const name = label(body.client_name) ?? 'MCP 客户端'
    return json({
      client_id: encodeClient({ name, redirects }), client_name: name, redirect_uris: redirects,
      grant_types: ['authorization_code'], response_types: ['code'], token_endpoint_auth_method: 'none',
    }, 201)
  }
  if (path === '/oauth/authorize' && req.method === 'GET') {
    const query = url.searchParams, client = decodeClient(query.get('client_id')), redirect = query.get('redirect_uri')
    if (!client || !redirect || !callback(redirect) || !registered(client.redirects, redirect)) return problem('invalid_client')
    const challenge = query.get('code_challenge'), resource = query.get('resource'), state = query.get('state')
    if (query.get('response_type') !== 'code' || query.get('code_challenge_method') !== 'S256' ||
      !/^[\w-]{43}$/.test(challenge ?? '') || state && state.length > 1024) return problem('invalid_request')
    if (resource && new URL(origin + '/mcp').href !== parseUrl(resource)?.href.replace(/[?#].*$/, '')) return problem('invalid_target')
    const started = await begin(db, client.name, { redirect, challenge: challenge!, state })
    return new Response(null, { status: 302, headers: { Location: '/#agent=' + started.code, 'Cache-Control': 'no-store' } })
  }
  if (path === '/oauth/token' && req.method === 'POST') {
    const form = new URLSearchParams(await req.text())
    if (form.get('grant_type') !== 'authorization_code') return problem('unsupported_grant_type')
    const code = form.get('code') ?? '', verifier = form.get('code_verifier') ?? '', redirect = form.get('redirect_uri')
    if (!/^[\w.~-]{43,128}$/.test(verifier) || !redirect || !code) return problem('invalid_request')
    const hash = (await digest(verifier)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
    const granted = await collect(db, code, { redirect, challenge: hash })
    return granted ? json({ access_token: granted.token, token_type: 'Bearer', expires_in: granted.seconds }) : problem('invalid_grant')
  }
  return missing()
}
