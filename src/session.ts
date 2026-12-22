import { authFor, cookieNamed, sessionCookie } from './auth'
import { digest, json } from './http'
import { identifyKey, type Identity } from './identity'
import type { Database } from './platform'
import type { Services } from './services'

export type Identified = { user: Identity | null; cookies: string[] }
const seconds = () => Math.floor(Date.now() / 1000)
const legacyCookie = (request: Request) => cookieNamed(request, 'ink_session')?.match(/^[\w-]{43}$/)?.[0]
export const unconfigured = () => json({ error: 'unavailable', message: '这个站点还没有配置登录密钥。' }, 503)

/** Both the current cookie and the one older browsers carry. */
export function expired(request: Request) {
  const secure = request.url.startsWith('https:') ? '; Secure' : ''
  return [sessionCookie(request), 'ink_session'].map(name => name + '=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0' + secure)
}

export function withCookies(response: Response, cookies: string[]) {
  const headers = new Headers(response.headers)
  for (const cookie of cookies) headers.append('Set-Cookie', cookie)
  return new Response(response.body, { status: response.status, headers })
}

export async function openSession(services: Services, request: Request, person: string, legacy?: string) {
  const auth = await authFor(services.auth!, request)
  const { headers, response } = await auth.api.openSession({ body: { person, legacy }, headers: request.headers, returnHeaders: true })
  if (!response) throw new Error('No session was opened')
  return { id: response.id, cookies: headers.getSetCookie() }
}

export async function identify(services: Services, request: Request): Promise<Identified> {
  const { db } = services
  if (!db) return { user: null, cookies: [] }
  const key = await identifyKey(db, request)
  if (key !== undefined) return { user: key, cookies: [] }
  if (!services.auth) return { user: null, cookies: [] }
  // A live connection answers with no headers a browser keeps, so it must not renew or replace anything.
  const quiet = request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
  if (cookieNamed(request, sessionCookie(request))) {
    const auth = await authFor(services.auth, request)
    const { headers, response } = await auth.api.getSession({ headers: request.headers, query: { disableRefresh: quiet }, returnHeaders: true })
    if (response) {
      const { user, session } = response
      // The browser now holds the new cookie, so the old one is on its way out.
      if (!quiet && session.legacy && legacyCookie(request)) await db.run('UPDATE sessions SET swapped=unixepoch() WHERE id=? AND swapped IS NULL', session.id)
      return {
        cookies: headers.getSetCookie(),
        user: {
          id: user.id, name: user.name, active: user.active ?? '', scope: null, pass: session.id,
          expires: Math.floor(new Date(session.expiresAt).getTime() / 1000), email: user.emailVerified && user.email || undefined,
        },
      }
    }
  }
  return upgrade(services, request, quiet)
}

type Old = { pass: string; purpose: string; id: string; name: string; active: string; email: string | null; expires: number }
type Replacement = { id: string; token: string; swapped: number | null; expiresAt: string }

/** A browser from before sign-in keeps its account: its old pass becomes a session on the next request. */
async function upgrade(services: Services, request: Request, quiet: boolean): Promise<Identified> {
  const db = services.db!, nobody = { user: null, cookies: [] }, token = legacyCookie(request)
  if (!token) return nobody
  const old = await db.one<Old>("SELECT passes.id AS pass,purpose,people.id,name,active,IIF(emailVerified,email,NULL) AS email,expires FROM passes JOIN people ON people.id=person " +
    "WHERE digest=? AND purpose IN ('session','upgraded') AND expires>unixepoch()", await digest(token))
  if (!old) return nobody
  const replacement = () => db.one<Replacement>('SELECT id,token,swapped,expiresAt FROM sessions WHERE legacy=?', old.pass)
  let found = await replacement()
  // Replaced and then signed out, or replaced long enough ago that the browser must have the new cookie.
  if (!found && old.purpose === 'upgraded') return nobody
  if (found && (found.expiresAt <= new Date().toISOString() || found.swapped && found.swapped < seconds() - 60)) return nobody
  const user = (session: string): Identity => ({
    id: old.id, name: old.name, active: old.active, scope: null, pass: session, expires: old.expires, email: old.email ?? undefined,
  })
  if (quiet) return { user: user(found?.id ?? old.pass), cookies: [] }
  if (!found) {
    try {
      const opened = await openSession(services, request, old.id, old.pass)
      await db.run("UPDATE passes SET purpose='upgraded' WHERE id=?", old.pass)
      return { user: user(opened.id), cookies: opened.cookies }
    } catch (error) {
      // Another request of the same page got there first.
      found = await replacement()
      if (!found) throw error
    }
  }
  const auth = await authFor(services.auth!, request)
  const { headers } = await auth.api.resumeSession({ body: { token: found.token }, headers: request.headers, returnHeaders: true })
  return { user: user(found.id), cookies: headers.getSetCookie() }
}

/** Signs one device out. An old sign-in that has not been replaced yet is listed, and ended, by its pass. */
export async function endSession(db: Database, person: string, id: string) {
  await db.batch([
    ["DELETE FROM passes WHERE person=? AND purpose IN ('session','upgraded') AND (id=? OR id=(SELECT legacy FROM sessions WHERE id=? AND userId=?))", person, id, id, person],
    ['DELETE FROM sessions WHERE id=? AND userId=?', id, person],
  ])
}

/** Signs out every device but `keep`, and voids sign-in links that were never used. */
export async function endOtherSessions(db: Database, person: string, keep = '') {
  await db.batch([
    ["DELETE FROM passes WHERE person=? AND purpose IN ('session','upgraded','transfer') AND id NOT IN (SELECT legacy FROM sessions WHERE id=? AND legacy IS NOT NULL) AND id<>?", person, keep, keep],
    ['DELETE FROM sessions WHERE userId=? AND id<>?', person, keep],
  ])
}
