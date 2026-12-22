import { keyed } from './auth'
import { digest, json } from './http'
import type { Services } from './services'

/** One subject, how often, and in how many seconds. `ip` stands for the caller's network address. */
export type Rule = [subject: 'ip' | (string & {}), max: number, seconds: number]

/** A home line holds a whole /64 of IPv6 addresses, so they count as one. */
export function address(request: Request) {
  const value = request.headers.get('cf-connecting-ip') ?? 'unknown'
  if (!value.includes(':')) return value
  const [head, tail] = value.split('::')
  const start = head ? head.split(':') : [], end = tail ? tail.split(':') : []
  const groups = tail === undefined ? start : [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end]
  return groups.slice(0, 4).join(':')
}

function wait(seconds: number) {
  const minutes = Math.ceil(seconds / 60)
  return json({ error: 'rate_limited', message: '操作太频繁，请' + (seconds > 90 ? ' ' + minutes + ' 分钟后' : '稍后') + '再试。' }, 429, { 'Retry-After': String(seconds) })
}

/** Counts this attempt under every rule. Answers 429 when one of them is used up. */
export async function throttle(services: Services, request: Request, action: string, rules: Rule[]) {
  const { db, auth } = services
  if (!db) return
  // Asked once per request: each question to the platform counts.
  if (auth?.limiter && rules.some(([subject]) => subject === 'ip') &&
    !(await auth.limiter.limit({ key: action + ':' + await keyed(auth.secret, 'ip:' + address(request)) })).success) return wait(60)
  for (const [subject, max, seconds] of rules) {
    const who = subject === 'ip' ? 'ip:' + address(request) : subject
    // Only a salted hash is stored or handed on. An address is never written down.
    const key = action + ':' + seconds + ':' + (auth ? await keyed(auth.secret, who) : await digest(who))
    const row = await db.one<{ count: number; wait: number }>('INSERT INTO limits(key,count,reset) VALUES(?,1,unixepoch()+?) ON CONFLICT(key) DO UPDATE SET ' +
      'count=IIF(reset<=unixepoch(),1,count+1),reset=IIF(reset<=unixepoch(),excluded.reset,reset) RETURNING count,reset-unixepoch() AS wait', key, seconds)
    if (row && row.count > max) return wait(Math.max(1, row.wait))
    // Old rows go now and then, so the table does not keep a line for every visitor.
    if (row?.count === 1 && Math.random() < .02) await db.run('DELETE FROM limits WHERE reset<unixepoch()')
  }
}
