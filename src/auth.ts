import { AsyncLocalStorage } from 'node:async_hooks'
import { createKyselyAdapter, kyselyAdapter } from '@better-auth/kysely-adapter'
import { createAuthEndpoint } from '@better-auth/core/api'
import { betterAuth } from 'better-auth/minimal'
import { setSessionCookie } from 'better-auth/cookies'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { encode } from './http'

export type AuthSettings = {
  /** The platform's database handle, in the form the sign-in library takes it. */
  database: unknown
  secret: string
  google?: { id: string; secret: string }
  mail?: { key: string; from: string }
  /** The addresses a deployment is served at. A computer running it for development leaves this empty. */
  site?: string
  /** A cheap first gate in front of the counters, where the platform has one. */
  limiter?: { limit(options: { key: string }): Promise<{ success: boolean }> }
}

const day = 86400
export const sessionSeconds = 90 * day
const local = ['http://127.0.0.1:8787', 'http://localhost:8787']
export const origins = (settings: AuthSettings) => settings.site ? settings.site.split(',') : local
/**
 * This site's address for links that leave it: a Google callback or a letter.
 * It comes from the list, so a made-up Host header cannot put another site into either.
 */
export const listedOrigin = (settings: AuthSettings, request: Request) => origins(settings).find(origin => origin === new URL(request.url).origin)
/** A development copy, where a code may be printed instead of sent. A deployment is never one. */
export const development = (settings: AuthSettings, request: Request) =>
  !settings.site && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(request.url).hostname)

// __Host- means no other host and no plain connection can have set it.
export const sessionCookie = (request: Request) => request.url.startsWith('https:') ? '__Host-inkflow_session' : 'inkflow_session'
export const cookieNamed = (request: Request, name: string) =>
  new RegExp('(?:^|;\\s*)' + name + '=([^;]*)').exec(request.headers.get('Cookie') ?? '')?.[1]

export async function keyed(secret: string, value: string) {
  const bytes = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes.encode(value))))
}

/** Codes the library wants delivered during one call. The caller sends them, so it knows when delivery fails. */
export const outbox = new AsyncLocalStorage<{ email: string; code: string }[]>()
export type Profile = { sub: string; email?: string; email_verified?: boolean | string }
/** What one Google callback decides about the profile it received, and who it signed in. */
export type GoogleHooks = {
  accept: (profile: Profile) => Promise<boolean>
  opened: (session: { userId: string; token: string }) => void
}

/** Library messages can quote what a person typed. Keep the words, drop the addresses and the details. */
const log = (level: string, message: string) => {
  // Refusing a profile makes the library report a missing address. That one is expected.
  if (level === 'error' && !message.includes('did not return an email')) console.error('Sign-in library', message.replace(/\S+@\S+/g, '[address]').split('\n')[0].slice(0, 200))
}

/** The library has no public call that opens a session for a known person, so this adds two server-only ones. */
function sessions() {
  return {
    id: 'inkflow-sessions',
    endpoints: {
      openSession: createAuthEndpoint.serverOnly({ method: 'POST', metadata: { $Infer: { body: {} as { person: string; legacy?: string } } } }, async ctx => {
        const { person, legacy } = ctx.body as { person: string; legacy?: string }
        const user = await ctx.context.internalAdapter.findUserById(person)
        const session = user && await ctx.context.internalAdapter.createSession(user.id, false, legacy ? { legacy } : undefined)
        if (!user || !session) return ctx.json(null)
        await setSessionCookie(ctx, { session, user })
        return ctx.json({ id: session.id, expires: session.expiresAt })
      }),
      resumeSession: createAuthEndpoint.serverOnly({ method: 'POST', metadata: { $Infer: { body: {} as { token: string } } } }, async ctx => {
        const found = await ctx.context.internalAdapter.findSession((ctx.body as { token: string }).token)
        if (!found) return ctx.json(null)
        await setSessionCookie(ctx, found)
        return ctx.json({ id: found.session.id })
      }),
    },
  }
}

async function build(settings: AuthSettings, origin: string, google?: GoogleHooks) {
  const secure = origin.startsWith('https:')
  const { kysely } = await createKyselyAdapter({ database: settings.database as never })
  const listed = origins(settings).includes(origin)
  return betterAuth({
    appName: 'inkFlow', baseURL: origin, basePath: '/api/auth', secret: settings.secret, trustedOrigins: [origin],
    // The database has no interactive transactions.
    database: kyselyAdapter(kysely!, { type: 'sqlite', transaction: false }),
    // A person is the library's user. `active` is this site's column, declared so that new rows fill it.
    user: { modelName: 'people', additionalFields: { active: { type: 'string', required: false, input: false, defaultValue: '' } } },
    session: {
      modelName: 'sessions', expiresIn: sessionSeconds, updateAge: day,
      additionalFields: { legacy: { type: 'string', required: false, input: false } },
    },
    account: { modelName: 'accounts', updateAccountOnSignIn: false, accountLinking: { enabled: true, allowDifferentEmails: false } },
    verification: { modelName: 'verifications' },
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    logger: { level: 'error', log },
    onAPIError: { errorURL: origin + '/#account=google-failed' },
    socialProviders: settings.google && listed ? {
      google: {
        clientId: settings.google.id, clientSecret: settings.google.secret,
        // Only openid, email and profile. Never pick up what another screen of this client was granted.
        includeGrantedScopes: false, prompt: 'select_account',
        // An empty address makes the library stop before it looks anyone up.
        // Only the callback brings the judgement of a profile, so anything else is refused.
        mapProfileToUser: async profile => await google?.accept(profile) ? { image: undefined } : { email: '' },
      },
    } : {},
    databaseHooks: {
      user: { create: { before: async user => ({ data: { ...user, name: user.name || '创作者', image: null } }) } },
      // Google's tokens are of no use here, so they are not kept.
      account: { create: { before: async account => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } }) } },
      session: { create: { after: async session => google?.opened(session) } },
    },
    advanced: {
      database: { generateId: 'uuid', validateSchema: false },
      ipAddress: { disableIpTracking: true },
      useSecureCookies: false,
      cookiePrefix: 'inkflow',
      defaultCookieAttributes: { secure },
      cookies: { session_token: { name: secure ? '__Host-inkflow_session' : 'inkflow_session' } },
    },
    plugins: [
      emailOTP({
        expiresIn: 600, allowedAttempts: 5, otpLength: 6,
        // A plain hash of six digits can be tried in a moment by whoever reads the database.
        storeOTP: { hash: code => keyed(settings.secret, code) },
        changeEmail: { enabled: true, verifyCurrentEmail: true },
        sendVerificationOTP: async ({ email, otp }) => { outbox.getStore()?.push({ email, code: otp }) },
      }),
      sessions(),
    ],
  })
}

type Auth = Awaited<ReturnType<typeof build>>
const built = new WeakMap<object, Map<string, Promise<Auth>>>()
export function authFor(settings: AuthSettings, request: Request, google?: GoogleHooks) {
  const { origin } = new URL(request.url)
  if (google) return build(settings, origin, google)
  const cache = built.get(settings.database as object) ?? new Map<string, Promise<Auth>>()
  built.set(settings.database as object, cache)
  const found = cache.get(origin) ?? build(settings, origin)
  cache.set(origin, found)
  return found
}
