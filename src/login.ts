import { getOAuthState } from 'better-auth/api'
import { authFor, development, keyed, listedOrigin, outbox, type GoogleHooks } from './auth'
import { erase, erasurePlan } from './erase'
import { forbidden, invalid, json, missing, payload } from './http'
import type { Identity } from './identity'
import { throttle, type Rule } from './limits'
import { deliver, letters, mailerFor } from './mail'
import { disconnect } from './meta'
import type { Services } from './services'
import { endOtherSessions, endSession, expired, unconfigured, withCookies } from './session'
import { countWorks, emailAddress, ensureSpace, moveSpaces } from './spaces'

const codeErrors: Record<string, string> = {
  INVALID_OTP: '验证码不对，或者已经失效。',
  OTP_EXPIRED: '验证码过期了，请重新获取。',
  TOO_MANY_ATTEMPTS: '输错太多次，这个验证码作废了。请重新获取。',
}
const errorCode = (error: unknown) => (error as { body?: { code?: string } }).body?.code ?? ''
function codeFailed(error: unknown) {
  const message = codeErrors[errorCode(error)]
  if (!message) throw error
  return json({ error: 'invalid_code', message }, 400)
}
const unsent = () => json({ error: 'unavailable', message: '验证码没有发出去，请稍后再试。' }, 502)
const digits = (value: unknown): value is string => typeof value === 'string' && /^\d{6}$/.test(value)
/** A browser signed in as this person. Programs and draft previews do not manage accounts. */
const person = (user: Identity | null) => user && !user.scope && !user.preview ? user : null
// Where to go after Google: only pages of this site, and only the fragments its own flows use.
const landing = /^\/(?:(?:room|p)\/[\w-]{1,64}|new)?(?:#(?:invite=[\w-]{36}|agent=[A-Z-]{9}|account=[a-z-]{1,24}))?$/

/** Guards on sending a code: per caller first, so a blocked caller does not use up an address's share. */
const sending = (email: string): Rule[] => [['ip', 20, 3600], ['ip', 60, 86400], ['mail:' + email, 1, 60], ['mail:' + email, 5, 3600], ['mail:' + email, 12, 86400]]

/** Closes this person's live connections in their spaces. */
async function drop(services: Services, id: string, subject = id, except?: string) {
  const spaces = await services.db!.all<{ workspace: string }>('SELECT workspace FROM members WHERE person=?', id)
  for (const { workspace } of spaces) await disconnect(services, workspace, subject, except)
}

/** Gives a temporary account its address, unless it has one or another account holds this one. */
const bind = (services: Services, id: string, email: string) =>
  services.db!.run('UPDATE OR IGNORE people SET email=?,emailVerified=1,updatedAt=? WHERE id=? AND email IS NULL', email, new Date().toISOString(), id)

/** What follows a proven sign-in, whichever way it was proven. */
async function signedIn(services: Services, me: Identity | null, opened: { userId: string; token: string }, move: boolean) {
  const db = services.db!
  if (me && me.id === opened.userId && !me.email) {
    // A temporary account just got its address. Whoever else was signed in to it, by a link or otherwise, is signed out.
    const session = (await db.one<{ id: string }>('SELECT id FROM sessions WHERE token=?', opened.token))!
    await endOtherSessions(db, me.id, session.id)
    await drop(services, me.id, me.id, me.id + ':' + session.id)
  } else if (me) {
    if (me.id !== opened.userId && !me.email && move) {
      await moveSpaces(db, me.id, opened.userId, (space, id) => disconnect(services, space, id))
    }
    // The browser carries the new session now, so the one it replaces ends.
    await endSession(db, me.id, me.pass)
    await drop(services, me.id, me.id + ':' + me.pass)
  }
  await ensureSpace(db, opened.userId)
}

async function verify(req: Request, services: Services, me: Identity | null, data: Record<string, unknown>) {
  const db = services.db!, settings = services.auth!
  const email = emailAddress(data.email), code = data.code
  if (!email || !digits(code)) return invalid('请填写邮箱和 6 位验证码。')
  const slow = await throttle(services, req, 'verify', [['ip', 30, 600], ['mail:' + email, 15, 600]])
  if (slow) return slow
  const auth = await authFor(settings, req)
  if (me && !me.email) {
    // Looked at without using it up, so the person can still choose what happens next.
    let taken = true
    try {
      await auth.api.checkVerificationOTP({ body: { email, type: 'sign-in', otp: code } })
    } catch (error) {
      if (errorCode(error) !== 'USER_NOT_FOUND') return codeFailed(error)
      taken = false
    }
    if (taken && data.choice !== 'switch' && data.choice !== 'move') return json({ taken: true, works: await countWorks(db, me.id) })
    // The code proved the address, so the account may take it. Nothing changes if that stopped being possible meanwhile.
    if (!taken && !await bind(services, me.id, email)) return json({ error: 'conflict', message: '账户状态刚刚变了，请刷新后再试。' }, 409)
  }
  let result
  try {
    result = await auth.api.signInEmailOTP({ body: { email, otp: code }, headers: req.headers, returnHeaders: true })
  } catch (error) {
    return codeFailed(error)
  }
  await signedIn(services, me, { userId: result.response.user.id, token: result.response.token }, data.choice === 'move')
  return withCookies(json({ ok: true }), [...result.headers.getSetCookie(), ...expired(req).filter(cookie => cookie.startsWith('ink_session='))])
}

/**
 * A test account by name, on a developer's own computer only. The same name is the same account every time.
 * Its address belongs to a domain that cannot exist, so no real account can be reached this way.
 */
async function tryAs(req: Request, services: Services, me: Identity | null, data: Record<string, unknown>) {
  const db = services.db!, settings = services.auth!, name = typeof data.name === 'string' ? data.name.trim() : ''
  if (!name || name.length > 20) return invalid('名字请用 1 至 20 个字。')
  const email = (/^[a-z0-9]+$/i.test(name) ? name.toLowerCase() : (await keyed('test', name)).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)) + '@inkflow.test'
  const known = await db.one('SELECT id FROM people WHERE email=?', email), auth = await authFor(settings, req)
  const code = await auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } })
  const { headers, response } = await auth.api.signInEmailOTP({ body: { email, otp: code }, headers: req.headers, returnHeaders: true })
  if (!known) await db.run('UPDATE people SET name=? WHERE id=?', name, response.user.id)
  // What was made before choosing a name comes along, or it could not be found again.
  await signedIn(services, me, { userId: response.user.id, token: response.token }, true)
  return withCookies(json({ ok: true }), [...headers.getSetCookie(), ...expired(req).filter(cookie => cookie.startsWith('ink_session='))])
}

async function startGoogle(req: Request, services: Services, me: Identity | null, data: Record<string, unknown>) {
  const settings = services.auth
  if (!settings?.google || !listedOrigin(settings, req)) return missing()
  const intent = data.intent === 'link' || data.intent === 'switch' ? data.intent : 'signin'
  if (intent === 'link' && !me) return forbidden()
  const slow = await throttle(services, req, 'google', [['ip', 30, 600]])
  if (slow) return slow
  const auth = await authFor(settings, req)
  const { headers, response } = await auth.api.signInSocial({
    headers: req.headers, returnHeaders: true,
    body: {
      provider: 'google', disableRedirect: true, errorCallbackURL: '/#account=google-failed',
      callbackURL: typeof data.next === 'string' && landing.test(data.next) ? data.next : '/',
      // Kept by the server with the one-time state. `from` is who asked, so the answer cannot land on someone else.
      additionalData: { intent, move: intent === 'switch' && data.move === true, from: me?.id ?? '' },
    },
  })
  return withCookies(json({ url: response.url }), headers.getSetCookie())
}

type Flow = { move?: boolean; outcome?: 'unverified' | 'expired' | 'taken' | 'other'; opened?: { userId: string; token: string } }

function judge(services: Services, me: Identity | null, flow: Flow): GoogleHooks {
  const db = services.db!
  const refuse = (outcome: Flow['outcome']) => { flow.outcome = outcome; return false }
  return {
    opened: session => { flow.opened = session },
    async accept(profile) {
      const asked = await getOAuthState() as { intent?: string; move?: boolean; from?: string } | null
      const email = profile.email?.trim().toLowerCase()
      if (!email || profile.email_verified !== true && profile.email_verified !== 'true') return refuse('unverified')
      if (!asked || asked.from && asked.from !== me?.id) return refuse('expired')
      // Leaving an account for another one has to have been confirmed by that account.
      const confirmed = !!me && asked.from === me.id && asked.intent === 'switch'
      flow.move = confirmed && asked.move === true
      const linked = await db.one<{ person: string }>("SELECT userId AS person FROM accounts WHERE providerId='google' AND accountId=?", profile.sub)
      const owner = linked?.person ?? (await db.one<{ person: string }>('SELECT id AS person FROM people WHERE email=?', email))?.person
      // Adding Google to this account, which a temporary account means by signing in with it too.
      if (!me || confirmed || me.email && asked.intent !== 'link') return true
      if (owner && owner !== me.id) return refuse('taken')
      if (!me.email) return await bind(services, me.id, email) ? true : refuse('expired')
      // A signed-in account only takes the Google account of its own address.
      return linked || email === me.email.toLowerCase() ? true : refuse('other')
    },
  }
}

export async function googleCallback(req: Request, services: Services, user: Identity | null) {
  const settings = services.auth
  if (!settings?.google || !listedOrigin(settings, req)) return missing()
  const slow = await throttle(services, req, 'google-callback', [['ip', 60, 600]])
  if (slow) return slow
  const me = person(user), flow: Flow = {}
  const auth = await authFor(settings, req, judge(services, me, flow))
  const response = await auth.handler(req)
  const to = (location: string, cookies = response.headers.getSetCookie()) =>
    withCookies(new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } }), cookies)
  if (flow.outcome) return to('/#account=google-' + flow.outcome)
  if (!flow.opened) return to('/#account=google-failed')
  await signedIn(services, me, flow.opened, !!flow.move)
  return to(response.headers.get('Location') ?? '/', [...response.headers.getSetCookie(), ...expired(req).filter(cookie => cookie.startsWith('ink_session='))])
}

function device(agent: string | null) {
  if (!agent) return '未知设备'
  const system = [['iPhone', /iPhone/], ['iPad', /iPad/], ['安卓手机', /Android/], ['Mac', /Macintosh|Mac OS X/], ['Windows 电脑', /Windows/], ['Linux 电脑', /Linux/]] as const
  const browser = [['微信', /MicroMessenger/], ['Edge', /Edg(e|A|iOS)?\//], ['Opera', /OPR\//], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]] as const
  const on = system.find(([, pattern]) => pattern.test(agent))?.[0]
  const with_ = browser.find(([, pattern]) => pattern.test(agent))?.[0]
  return on && with_ ? on + ' 上的 ' + with_ : on ?? with_ ?? '命令行或其他程序'
}

async function devices(req: Request, services: Services, me: Identity, id?: string) {
  const db = services.db!
  if (req.method === 'GET' && !id) {
    const rows = await db.all<{ id: string; userAgent: string | null; updatedAt: string }>(
      'SELECT id,userAgent,updatedAt FROM sessions WHERE userId=? AND expiresAt>? ORDER BY updatedAt DESC', me.id, new Date().toISOString())
    // Sign-ins from before this version that have not been used since.
    const old = await db.all<{ id: string; used: number }>("SELECT id,expires-7776000 AS used FROM passes WHERE person=? AND purpose='session' AND expires>unixepoch()", me.id)
    return json({ devices: [
      ...rows.map(row => ({ id: row.id, name: device(row.userAgent), used: row.updatedAt, current: row.id === me.pass })),
      ...old.map(row => ({ id: row.id, name: '旧版本登录的浏览器', used: new Date(row.used * 1000).toISOString(), current: row.id === me.pass })),
    ] })
  }
  if (req.method !== 'DELETE') return missing()
  if (id) {
    await endSession(db, me.id, id)
    await drop(services, me.id, me.id + ':' + id)
    return id === me.pass ? withCookies(json({ ok: true }), expired(req)) : json({ ok: true })
  }
  await endOtherSessions(db, me.id, me.pass)
  await drop(services, me.id, me.id, me.id + ':' + me.pass)
  return json({ ok: true })
}

async function changeEmail(req: Request, services: Services, me: Identity, step: string, data: Record<string, unknown>) {
  const settings = services.auth!, mailer = mailerFor(settings, req)
  if (!me.email || !mailer) return forbidden()
  const next = emailAddress(data.email)
  if (step !== 'start' && (!next || next === me.email || !digits(data.code))) return invalid('请填写新的邮箱和 6 位验证码。')
  // Both steps that send a letter are counted like any other code.
  const slow = await throttle(services, req, step === 'confirm' ? 'verify' : 'code',
    step === 'confirm' ? [['ip', 30, 600], ['mail:' + next, 15, 600]] : sending(step === 'start' ? me.email : next!))
  if (slow) return slow
  const auth = await authFor(settings, req)
  if (step === 'start') {
    const code = await auth.api.createVerificationOTP({ body: { email: me.email, type: 'email-verification' } })
    return await deliver(mailer, letters.code(me.email, code, '确认更换登录邮箱')) ? json({ sent: true }) : unsent()
  }
  if (step === 'new') {
    const issued: { email: string; code: string }[] = []
    try {
      await outbox.run(issued, () => auth.api.requestEmailChangeEmailOTP({ body: { newEmail: next!, otp: data.code as string }, headers: req.headers }))
    } catch (error) {
      return codeFailed(error)
    }
    // Nothing is issued for an address another account holds. The answer is the same either way.
    for (const letter of issued) if (!await deliver(mailer, letters.code(letter.email, letter.code, '把这个邮箱设为登录邮箱'))) return unsent()
    return json({ sent: true })
  }
  if (step !== 'confirm') return missing()
  let result
  try {
    result = await auth.api.changeEmailEmailOTP({ body: { newEmail: next!, otp: data.code as string }, headers: req.headers, returnHeaders: true })
  } catch (error) {
    return codeFailed(error)
  }
  await endOtherSessions(services.db!, me.id, me.pass)
  await drop(services, me.id, me.id, me.id + ':' + me.pass)
  await deliver(mailer, letters.emailChanged(me.email, next!, true))
  await deliver(mailer, letters.emailChanged(next!, next!, false))
  return withCookies(json({ ok: true }), result.headers.getSetCookie())
}

async function remove(req: Request, services: Services, me: Identity, step: string | undefined, data: Record<string, unknown>) {
  const db = services.db!, settings = services.auth!, mailer = mailerFor(settings, req)
  // How this person shows it is still them.
  const proof = !me.email ? 'confirm' : mailer ? 'code' : 'fresh'
  if (req.method === 'GET' && !step) return json({ ...await erasurePlan(db, me.id), proof })
  if (req.method !== 'POST') return missing()
  if (step === 'code') {
    if (proof !== 'code') return forbidden()
    const slow = await throttle(services, req, 'code', sending(me.email!))
    if (slow) return slow
    const code = await (await authFor(settings, req)).api.createVerificationOTP({ body: { email: me.email!, type: 'email-verification' } })
    return await deliver(mailer!, letters.code(me.email!, code, '注销 inkFlow 账户')) ? json({ sent: true }) : unsent()
  }
  if (step) return missing()
  const blocked = (await erasurePlan(db, me.id)).blocked
  const conflict = (spaces: typeof blocked) => json({ error: 'conflict', message: '请先把还有其他成员的空间转让出去。', blocked: spaces }, 409)
  if (blocked.length) return conflict(blocked)
  if (proof === 'confirm' && data.confirm !== true) return invalid('请确认要注销。')
  if (proof === 'code') {
    if (!digits(data.code)) return invalid('请填写 6 位验证码。')
    const slow = await throttle(services, req, 'verify', [['ip', 30, 600], ['mail:' + me.email, 15, 600]])
    if (slow) return slow
    try {
      await (await authFor(settings, req)).api.verifyEmailOTP({ body: { email: me.email!, otp: data.code } })
    } catch (error) {
      return codeFailed(error)
    }
  }
  if (proof === 'fresh') {
    const session = await db.one<{ createdAt: string }>('SELECT createdAt FROM sessions WHERE id=?', me.pass)
    if (!session || Date.parse(session.createdAt) < Date.now() - 600_000) return json({ error: 'forbidden', message: '请退出后重新登录，10 分钟内再来注销。' }, 403)
  }
  const left = await erase(services, req, me, (space, id) => disconnect(services, space, id))
  return left.length ? conflict(left) : withCookies(json({ ok: true }), expired(req))
}

/** /api/login: which ways are offered, signing in, and looking after the account. */
export async function login(req: Request, services: Services, user: Identity | null, path: string) {
  const settings = services.auth, [step, part] = path.split('/'), me = person(user)
  const mailer = settings && mailerFor(settings, req)
  if (!path && req.method === 'GET') {
    return json({ email: !!mailer, local: !!settings && development(settings, req), google: !!(settings?.google && listedOrigin(settings, req)) })
  }
  if (!settings) return unconfigured()
  // A program's key, or a preview of one draft, signs nobody in and manages no account.
  if (user && !me) return forbidden()
  const data = req.method === 'POST' ? await payload(req) : {}
  if (req.method === 'POST' && step === 'code' && !part) {
    if (!mailer) return missing()
    const email = emailAddress(data.email)
    if (!email) return invalid('请填写有效的邮箱。')
    const slow = await throttle(services, req, 'code', sending(email))
    if (slow) return slow
    // The same steps for every address, registered or not.
    const code = await (await authFor(settings, req)).api.createVerificationOTP({ body: { email, type: 'sign-in' } })
    return await deliver(mailer, letters.code(email, code, '登录 inkFlow')) ? json({ sent: true }) : unsent()
  }
  if (req.method === 'POST' && step === 'verify' && !part) return mailer ? verify(req, services, me, data) : missing()
  if (req.method === 'POST' && step === 'test' && !part) return development(settings, req) ? tryAs(req, services, me, data) : missing()
  if (req.method === 'POST' && step === 'google' && !part) return startGoogle(req, services, me, data)
  if (!me) return forbidden()
  const db = services.db!
  if (step === 'account' && !part && req.method === 'GET') {
    const found = await db.one<{ google: number; agents: number }>("SELECT EXISTS(SELECT 1 FROM accounts WHERE userId=? AND providerId='google') AS google," +
      "(SELECT COUNT(*) FROM passes WHERE person=? AND purpose='agent' AND expires>unixepoch()) AS agents", me.id, me.id)
    return json({ name: me.name, email: me.email, google: !!found!.google, agents: found!.agents })
  }
  if (step === 'devices') return devices(req, services, me, part)
  if (step === 'google' && !part && req.method === 'DELETE') {
    // At least one way in must remain, and only a code by mail can be it.
    if (!me.email || !mailer) return json({ error: 'conflict', message: '这个站点现在只能用 Google 登录，不能解绑。' }, 409)
    await db.run("DELETE FROM accounts WHERE userId=? AND providerId='google'", me.id)
    return json({ ok: true })
  }
  if (step === 'change' && part && req.method === 'POST') return changeEmail(req, services, me, part, data)
  if (step === 'erase') return remove(req, services, me, part, data)
  return missing()
}
