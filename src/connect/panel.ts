/**
 * Who connected what, and who may use it. Every source of accounts goes through here: this file keeps
 * the record, checks permission, and turns what an account can do into operations of the site.
 */
import { identifier, invalid, json, label, missing, object, payload, unavailable, forbidden } from '../http'
import { authorization, editable, type Identity } from '../identity'
import { throttle } from '../limits'
import type { Database, Statement } from '../platform'
import type { Sender } from '../remote'
import type { Services } from '../services'
import { vault } from '../vault'
import { direct } from './direct'
import { accepts, shapeOf, type Shape } from './schema'
import { SourceProblem, type Account, type Offer, type ServiceSource } from './source'

export type Linked = { id: string; owner: string; workspace: string | null; service: string | null }
type Row = {
  id: string; owner: string; source: string; service: string; external: string; slug: string; name: string
  account: string | null; host: string | null; sign: Offer['sign']; expired: number; closing: number
}
export type Contract = Shape & {
  name: string; method: 'MCP'; tool: string; title: string; reads?: boolean
  /** A person's word that it only queries, and the owner's permission for their own assistants to use it. */
  confirmed?: boolean; agent?: boolean
  /** The service says it changes data. */
  writes?: boolean
  featured?: boolean
  note?: string
  /** No longer offered by the service. Kept so that what already uses it says why it fails. */
  gone?: boolean; host?: string
}

const sources = (services: Services, origin: string, send?: Sender) => {
  const own = direct(services, origin, send)
  const all: [string, ServiceSource][] = [['direct', own], ...services.gateway ? [['gateway', services.gateway] as [string, ServiceSource]] : []]
  return { own, all, of: (name: string) => all.find(([source]) => source === name)?.[1] }
}
const toAccount = (row: Row): Account => ({
  id: row.external, service: row.service, label: row.account ?? undefined, name: row.name, host: row.host ?? undefined, sign: row.sign,
})
const marks = (items: unknown[]) => items.map(() => '?').join()

/** Its owner turned on "members may use it" for this space, and is still a member there. */
async function sharedIn(db: Database, service: string, workspace: string) {
  return !!await db.one('SELECT 1 AS found FROM service_spaces s JOIN services v ON v.id=s.service ' +
    'JOIN members m ON m.workspace=s.workspace AND m.person=v.owner WHERE s.service=? AND s.workspace=?', service, workspace)
}

/** An operation of a connected account belongs to a space only where it is shared. */
export async function placed<T extends Linked>(db: Database, item: T, workspace?: string | null): Promise<T> {
  if (!item.service) return item
  return { ...item, workspace: workspace && await sharedIn(db, item.service, workspace) ? workspace : null }
}
/** The same for a whole list: the accounts whose operations count as this space's. */
export async function sharedWith(db: Database, workspace: string | null) {
  if (!workspace) return new Set<string>()
  const rows = await db.all<{ service: string }>('SELECT s.service FROM service_spaces s JOIN services v ON v.id=s.service ' +
    'JOIN members m ON m.workspace=s.workspace AND m.person=v.owner WHERE s.workspace=?', workspace)
  return new Set(rows.map(row => row.service))
}
export const spaceOfWork = async (db: Database, room: string) =>
  (await db.one<{ workspace: string }>('SELECT p.workspace FROM artifacts a JOIN projects p ON p.id=a.project WHERE a.id=?', room))?.workspace

/** The space through which this caller reaches a shared operation. */
export async function reachedThrough(db: Database, user: Identity, service: string) {
  return (await db.one<{ workspace: string }>('SELECT s.workspace FROM service_spaces s JOIN services v ON v.id=s.service ' +
    'JOIN members m ON m.workspace=s.workspace AND m.person=? JOIN members o ON o.workspace=s.workspace AND o.person=v.owner ' +
    'WHERE s.service=? AND (? IS NULL OR s.workspace=?) LIMIT 1', user.id, service, user.scope, user.scope))?.workspace
}

/** Whether the account's owner lent this operation to the program's issuer, who is that owner. */
export const lent = (owner: string, contract: Pick<Contract, 'agent'>, user: Identity) => owner === user.id && !!contract.agent

/** Runs one operation of a connected account. The caller has already been allowed to reach it. */
export async function use(services: Services, entry: { service: string | null; contract: string }, user: Identity | null, input: unknown, origin: string, send?: Sender) {
  const db = services.db!
  const row = await db.one<Row>('SELECT * FROM services WHERE id=?', entry.service)
  if (!row || row.closing) return missing()
  const contract = JSON.parse(entry.contract) as Contract
  // A program's key acts for the person who issued it. It does only what that person, as the account's
  // owner, ticked for their assistants. Sharing an account with members gives their assistants nothing.
  if (user?.scope && !lent(row.owner, contract, user)) {
    return json({ error: 'needs_person', message: '账号主人没有把这一项交给 AI 助手。账号是你的话，请在「连接器」里打开这个服务，勾上它。' }, 403)
  }
  if (!accepts(contract, input ?? {})) return invalid('输入和这个操作要求的不一致。')
  const source = sources(services, origin, send).of(row.source)
  if (!source) return unavailable()
  const response = await source.run(toAccount(row), contract.tool, input ?? {})
  const expired = response.status === 401 ? 1 : response.ok ? 0 : row.expired
  if (expired !== row.expired) await db.run('UPDATE services SET expired=? WHERE id=?', expired, row.id)
  // The envelope of a remote tool, so that everything which reads one reads these too.
  return response.ok ? json({ structuredContent: await response.json() }) : response
}

const clean = (value: unknown, limit: number) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, limit) : ''

/** Reads what the account can do now. An operation keeps its id and name for as long as the account lives. */
async function sync(services: Services, row: Row, source: ServiceSource) {
  const db = services.db!, box = await vault(services.cipher!)
  const abilities = await source.actions(toAccount(row))
  const old = await db.all<{ id: string; name: string; contract: string }>('SELECT id,name,contract FROM connections WHERE service=?', row.id)
  const byTool = new Map(old.map(item => [(JSON.parse(item.contract) as Contract).tool, item]))
  const used = await db.all<{ name: string }>('SELECT name FROM connections WHERE COALESCE(workspace,owner)=?', row.owner)
  const taken = new Set([...used.map(item => item.name), ...services.registry.describe().map(item => item.name)])
  const fresh = (tool: string) => {
    const base = (row.slug + '.' + tool.replace(/[^a-zA-Z0-9._-]/g, '_')).slice(0, 64)
    let name = base
    for (let n = 2; taken.has(name); n++) name = base.slice(0, 60) + '_' + n
    taken.add(name)
    return name
  }
  const writes: Statement[] = []
  for (const ability of abilities.slice(0, 300)) {
    const shape = /^[\w.-]{1,100}$/.test(ability.name) ? shapeOf(ability.inputs) : null
    if (!shape) continue
    const known = byTool.get(ability.name)
    byTool.delete(ability.name)
    const before = known && JSON.parse(known.contract) as Contract
    const name = known?.name ?? fresh(ability.name), id = known?.id ?? crypto.randomUUID()
    const description = clean(ability.description, 240)
    const contract: Contract = {
      name, method: 'MCP', tool: ability.name, title: clean(ability.title, 80) || ability.name, ...shape,
      reads: !ability.writes && (ability.reads || before?.confirmed) || undefined, writes: ability.writes || undefined,
      confirmed: !ability.writes && before?.confirmed || undefined, agent: before?.agent, host: row.host ?? undefined, featured: ability.featured || undefined, note: ability.note,
    }
    // Sealed anew each time, so answers cached for the earlier sign-in are not served again.
    const config = await box.lock(id, {})
    const next = JSON.stringify(contract)
    writes.push(known ? ["UPDATE connections SET description=?1,contract=CASE WHEN json_extract(contract,'$.agent') THEN json_set(?2,'$.agent',json('true')) ELSE json_remove(?2,'$.agent') END,config=?3 WHERE id=?4",
      description, next, config, id]
      : ['INSERT OR IGNORE INTO connections(id,owner,name,description,config,contract,service) VALUES(?,?,?,?,?,?,?)',
        id, row.owner, name, description, config, next, row.id])
  }
  for (const item of byTool.values()) writes.push(['UPDATE connections SET contract=? WHERE id=?', JSON.stringify({ ...JSON.parse(item.contract), gone: true }), item.id])
  for (let start = 0; start < writes.length; start += 50) await db.batch(writes.slice(start, start + 50))
}

/** Operation names start with this, so it may not meet a name this person already uses. */
async function freeSlug(services: Services, owner: string, service: string) {
  const db = services.db!
  const base = identifier(service) && !service.includes('.') ? service.slice(0, 30) : 'service'
  const taken = new Set([
    ...(await db.all<{ slug: string }>('SELECT slug FROM services WHERE owner=?', owner)).map(item => item.slug),
    ...(await db.all<{ name: string }>('SELECT name FROM connections WHERE owner=?', owner)).map(item => item.name.split('.')[0]),
    ...services.registry.describe().map(item => item.name.split('.')[0]),
  ])
  let slug = base
  for (let n = 2; taken.has(slug); n++) slug = base + n
  return slug
}

/** Records an account a source just handed over. A failure to list what it can do leaves it connected. */
async function record(services: Services, user: Identity, from: string, source: ServiceSource, account: Account) {
  const db = services.db!
  let row = await db.one<Row>('SELECT * FROM services WHERE source=? AND external=?', from, account.id)
  if (row && row.owner !== user.id) throw new SourceProblem('这个账号属于另一个人。', 403)
  const listed = row ? undefined : (await source.catalog()).find(offer => offer.service === account.service)
  const name = row?.name ?? label(listed?.label ?? account.name, 40) ?? account.service
  const sign = account.sign ?? listed?.sign ?? row?.sign ?? 'approve'
  if (row) {
    // Connected again while it was still waiting to be removed: it is wanted after all.
    const slug = row.closing ? await freeSlug(services, user.id, account.service) : row.slug
    await db.run('UPDATE services SET account=?,sign=?,slug=?,expired=0,closing=0 WHERE id=?', account.label ?? row.account, sign, slug, row.id)
  } else {
    await db.run('INSERT OR IGNORE INTO services(id,owner,source,service,external,slug,name,account,host,sign) VALUES(?,?,?,?,?,?,?,?,?,?)',
      crypto.randomUUID(), user.id, from, account.service, account.id, await freeSlug(services, user.id, account.service),
      name, account.label ?? null, account.host ?? null, sign)
  }
  row = await db.one<Row>('SELECT * FROM services WHERE source=? AND external=?', from, account.id)
  if (!row) throw new SourceProblem('没有保存成功，请再试一次。', 409)
  try {
    await sync(services, row, source)
  } catch (error) {
    if (!(error instanceof SourceProblem)) throw error
  }
  return row.id
}

/** Removes an account which is already stopped. False while its source cannot be reached. */
async function remove(services: Services, source: ServiceSource | undefined, row: Row) {
  if (!source) return false
  try { await source.disconnect(toAccount(row)) } catch { return false }
  await services.db!.run('DELETE FROM services WHERE id=? AND closing>0', row.id)
  return true
}

/** Stops an account at once, whatever its source can do right now, then removes it there. */
async function close(services: Services, source: ServiceSource | undefined, row: Row) {
  await services.db!.batch([
    ['DELETE FROM connections WHERE service=?', row.id],
    ['DELETE FROM service_spaces WHERE service=?', row.id],
    // Its names are free for a new account.
    ['UPDATE services SET closing=unixepoch(),slug=? WHERE id=?', '~' + row.id, row.id],
  ])
  return remove(services, source, row)
}

/** Asks again for accounts whose source could not be reached when they were disconnected. */
export async function retryClosing(services: Services, origin: string, send?: Sender, owner?: string) {
  const db = services.db
  if (!db || !services.cipher) return
  const all = sources(services, origin, send)
  // Someone opening the panel does not wait again for a service which has only just failed to answer.
  const rows = await db.all<Row>("SELECT * FROM services WHERE closing>0 AND (?1 IS NULL OR owner=?1 AND (source<>'direct' OR closing<unixepoch()-60)) ORDER BY closing LIMIT 20", owner ?? null)
  for (const row of rows) {
    // To the back of the line, so one which keeps failing does not hold up the rest.
    if (!await remove(services, all.of(row.source), row)) await db.run('UPDATE services SET closing=unixepoch() WHERE id=? AND closing>0', row.id)
  }
}

/** What moves with a temporary account to the one its owner proved is theirs too. Both keep their accounts. */
export async function handOver(db: Database, from: string, to: string): Promise<Statement[]> {
  const moving = await db.all<{ id: string; slug: string }>('SELECT id,slug FROM services WHERE owner=?', from)
  const taken = new Set([
    ...(await db.all<{ slug: string }>('SELECT slug FROM services WHERE owner=?', to)).map(item => item.slug),
    ...(await db.all<{ name: string }>('SELECT name FROM connections WHERE owner=?', to)).map(item => item.name.split('.')[0]),
  ])
  const renamed: Statement[] = []
  for (const { id, slug } of moving) {
    let next = slug
    for (let n = 2; taken.has(next) || next !== slug && moving.some(item => item.slug === next); n++) next = slug + n
    taken.add(next)
    // Works go on calling an operation by the name they used: their links carry it.
    if (next !== slug) renamed.push(['UPDATE services SET slug=? WHERE id=?', next, id],
      ['UPDATE connections SET name=substr(?||substr(name,?),1,64) WHERE service=?', next, slug.length + 1, id])
  }
  return [
    ...renamed,
    ['UPDATE services SET owner=? WHERE owner=?', to, from],
    // The same address connected by both: both stay, and pasting it again renews the one already there.
    ["UPDATE direct_accounts SET address=address||'#'||id WHERE owner=? AND address IN (SELECT address FROM direct_accounts WHERE owner=?)", from, to],
    ['UPDATE direct_accounts SET owner=? WHERE owner=?', to, from],
    ['DELETE FROM service_requests WHERE owner=?', from],
    // The gateway knows these accounts by the token which made them, so that token goes on using them.
    ['UPDATE gateway_accounts SET holder=COALESCE(holder,person),person=? WHERE person=?', to, from],
    ['UPDATE gateway_people SET heir=? WHERE person=? OR heir=?', to, from, from],
    ['DELETE FROM gateway_signins WHERE person=?', from],
  ]
}

async function pendingRequest(services: Services, user: Identity, from: string, request: string) {
  const id = crypto.randomUUID()
  await services.db!.batch([
    ['DELETE FROM service_requests WHERE expires<=unixepoch()'],
    ['INSERT INTO service_requests(id,owner,source,request,expires) VALUES(?,?,?,?,unixepoch()+600)', id, user.id, from, request],
  ])
  return id
}

type Waiting = { id: string; source: string; request: string }
async function progress(services: Services, user: Identity, all: ReturnType<typeof sources>, waiting: Waiting) {
  const source = all.of(waiting.source)
  if (!source) return { state: 'failed' as const, reason: '这个来源现在不可用。' }
  const found = await source.progress({ person: user.id, session: user.pass }, waiting.request)
  if (found.state === 'waiting') return { state: found.state }
  const id = found.state === 'connected' && found.account ? await record(services, user, waiting.source, source, found.account) : undefined
  await services.db!.run('DELETE FROM service_requests WHERE id=?', waiting.id)
  return { state: found.state, id, reason: found.reason }
}

async function list(services: Services, user: Identity, all: ReturnType<typeof sources>, workspace: string | null, origin: string, send?: Sender) {
  const db = services.db!
  // An approval finished while nobody was watching still shows up here.
  for (const waiting of await db.all<Waiting>('SELECT id,source,request FROM service_requests WHERE owner=? AND expires>unixepoch() LIMIT 5', user.id)) {
    await progress(services, user, all, waiting).catch(() => {})
  }
  const member = workspace ? await authorization(db, user, 'workspace', workspace) : null
  if (workspace && !member) return forbidden()
  const offers: (Offer & { source: string })[] = [], reached: string[] = []
  for (const [name, source] of all.all) {
    // A gateway which is down must not take the rest of the panel with it.
    const catalog = await source.catalog().catch(() => [])
    if (catalog.length) reached.push(name)
    for (const offer of catalog) {
      if (!offers.some(item => item.service === offer.service)) offers.push({ ...offer, source: name })
    }
  }
  // Its source answers again, so what waited to be removed there can go now.
  if (await db.one('SELECT 1 AS found FROM services WHERE owner=? AND closing>0 AND source IN (SELECT value FROM json_each(?))',
    user.id, JSON.stringify(reached))) await retryClosing(services, origin, send, user.id)
  const rows = await db.all<Row>('SELECT * FROM services WHERE owner=? ORDER BY created,rowid', user.id)
  const ids = rows.map(row => row.id)
  const actions = ids.length ? await db.all<{ id: string; service: string; description: string; contract: string }>(
    'SELECT id,service,description,contract FROM connections WHERE service IN (' + marks(ids) + ') ORDER BY rowid', ...ids) : []
  const shared = new Set(workspace ? (await db.all<{ service: string }>('SELECT service FROM service_spaces WHERE workspace=?', workspace)).map(item => item.service) : [])
  // In a space with nobody else there is nobody to share with.
  const others = workspace && await db.one('SELECT 1 AS found FROM members WHERE workspace=? AND person<>? LIMIT 1', workspace, user.id)
  /** What to ask for when a secret is pasted anew, or for a further account. */
  const asked = (row: Row) => row.sign !== 'paste' ? undefined : row.source === 'direct' ? [{ name: 'key', label: '密钥', secret: true }]
    : offers.find(offer => offer.source === row.source && offer.service === row.service)?.fields
  return json({
    canShare: editable(member?.role), alone: !others,
    services: rows.map(row => ({
      id: row.id, service: row.service, name: row.name, account: row.account ?? undefined, host: row.host ?? undefined,
      sign: row.sign, expired: !!row.expired, closing: !!row.closing, shared: shared.has(row.id), fields: asked(row),
      actions: actions.filter(item => item.service === row.id).flatMap(item => {
        const contract = JSON.parse(item.contract) as Contract
        return contract.gone ? [] : [{ id: item.id, name: contract.name, title: contract.title, description: contract.note ?? item.description,
          reads: !!contract.reads, agent: !!contract.agent, featured: !!contract.featured }]
      }).sort((a, b) => Number(b.featured) - Number(a.featured)),
    })),
    // A service stands in one place only: once connected, here or through another source, it is not offered.
    offers: offers.map(offer => ({ ...offer, connected: rows.find(row => !row.closing && row.service === offer.service)?.id })),
  })
}

async function share(services: Services, user: Identity, row: Row, body: Record<string, unknown>) {
  const db = services.db!
  if (typeof body.workspace !== 'string' || typeof body.shared !== 'boolean') return invalid()
  const member = await authorization(db, user, 'workspace', body.workspace)
  if (!editable(member?.role)) return forbidden()
  if (!body.shared) {
    await db.batch([
      ['DELETE FROM service_spaces WHERE service=? AND workspace=?', row.id, body.workspace],
      // Works of that space lose it at once, readers of their public pages included.
      ['DELETE FROM links WHERE connection IN (SELECT id FROM connections WHERE service=?) AND room IN ' +
        '(SELECT a.id FROM artifacts a JOIN projects p ON p.id=a.project WHERE p.workspace=?)', row.id, body.workspace],
    ])
    return json({ shared: false })
  }
  // One name means one account in a space, or a work could not tell two of them apart.
  const clash = await db.one('SELECT 1 AS found FROM connections WHERE service IS NOT ?1 AND (workspace=?2 OR service IN ' +
    '(SELECT service FROM service_spaces WHERE workspace=?2)) AND name IN (SELECT name FROM connections WHERE service=?1) LIMIT 1', row.id, body.workspace)
  if (clash) return json({ error: 'conflict', message: '这个空间里已经有人共享了同名的服务。请先让对方关掉。' }, 409)
  await db.run('INSERT OR IGNORE INTO service_spaces(service,workspace) VALUES(?,?)', row.id, body.workspace)
  return json({ shared: true })
}

/** /api/services. Only the person at the browser manages their accounts: no program and no preview. */
export async function panel(req: Request, services: Services, user: Identity | null, send?: Sender): Promise<Response> {
  const { db, cipher } = services
  if (!db || !cipher) return unavailable()
  if (!user || user.scope || user.preview) return forbidden()
  const url = new URL(req.url), { method } = req
  const [, , , id, op] = url.pathname.split('/')
  const all = sources(services, url.origin, send), owner = { person: user.id, session: user.pass }
  const body = method === 'GET' ? {} : await payload(req)
  const waitFor = async (from: string, started: { url: string; request: string }) => {
    // The page is opened by the browser, so a source may not send it anywhere but a web page.
    if (new URL(started.url).protocol !== 'https:') throw new SourceProblem('授权页面需要是 HTTPS 地址。', 502)
    return json({ state: 'approve', url: started.url, request: await pendingRequest(services, user, from, started.request) })
  }
  const connected = async (from: string, source: ServiceSource, account: Account) => json({ state: 'connected', id: await record(services, user, from, source, account) })
  const values = () => Object.fromEntries(Object.entries(object(body.values) ? body.values : {})
    .filter((item): item is [string, string] => typeof item[1] === 'string' && item[1].length <= 8192 && !/[\r\n]/.test(item[1])))
  try {
    // Each of these reaches another site, and some register this site there.
    if (method === 'POST' && (!id || id === 'address' || op === 'signin' || op === 'another')) {
      const slow = await throttle(services, req, 'connect', [[user.id, 30, 600]])
      if (slow) return slow
    }
    if (!id && method === 'GET') return await list(services, user, all, url.searchParams.get('workspace'), url.origin, send)
    if (!id && method === 'POST') {
      const from = String(body.source), source = all.of(from), service = String(body.service)
      if (!source) return missing()
      const offer = (await source.catalog()).find(item => item.service === service)
      if (!offer) return missing()
      if (offer.sign !== 'approve') return await connected(from, source, await source.paste(owner, service, values()))
      const row = await db.one<Row>('SELECT * FROM services WHERE owner=? AND source=? AND service=? AND closing=0', user.id, from, service)
      return await waitFor(from, await source.start(owner, service, url.origin, row ? toAccount(row) : undefined))
    }
    if (id === 'address' && method === 'POST') {
      const address = typeof body.url === 'string' ? body.url.trim() : ''
      const key = typeof body.key === 'string' && body.key.length <= 8192 && !/[\r\n]/.test(body.key) ? body.key.trim() || undefined : undefined
      const result = await all.own.address(owner, address, key, label(body.name, 40))
      if (result.state === 'connected') return await connected('direct', all.own, result.account)
      if (result.state === 'approve') return await waitFor('direct', result)
      return json(result)
    }
    if (id === 'requests' && method === 'GET') {
      const waiting = await db.one<Waiting>('SELECT id,source,request FROM service_requests WHERE id=? AND owner=? AND expires>unixepoch()', op, user.id)
      return waiting ? json(await progress(services, user, all, waiting)) : missing()
    }
    const row = await db.one<Row>('SELECT * FROM services WHERE id=? AND owner=?', id, user.id)
    if (!row) return missing()
    const source = all.of(row.source)
    if (!op && method === 'DELETE') {
      const gone = row.closing ? await remove(services, source, row) : await close(services, source, row)
      return json({ disconnected: true, pending: !gone })
    }
    if (row.closing) return missing()
    if (!op && method === 'PATCH') {
      if (!Array.isArray(body.actions)) return await share(services, user, row, body)
      // Ticks of this account's operations, many at once. One statement, so quick clicks cannot undo each other.
      if (typeof body.agent !== 'boolean' || body.actions.length > 500 || !body.actions.every(item => typeof item === 'string')) return invalid()
      await db.run("UPDATE connections SET contract=json_set(contract,'$.agent',json(?)) WHERE service=? AND id IN (SELECT value FROM json_each(?))",
        String(body.agent), row.id, JSON.stringify(body.actions))
      return json({ updated: true })
    }
    if (!source) return unavailable()
    if (op === 'signin' && method === 'POST') {
      if (row.sign === 'paste') return await connected(row.source, source, await source.paste(owner, row.service, values(), toAccount(row)))
      return await waitFor(row.source, await source.start(owner, row.service, url.origin, toAccount(row)))
    }
    if (op === 'another' && method === 'POST') {
      if (row.sign === 'paste') return await connected(row.source, source, await source.paste(owner, row.service, values(), toAccount(row), true))
      return await waitFor(row.source, await source.start(owner, row.service, url.origin, toAccount(row), true))
    }
    if (op === 'refresh' && method === 'POST') {
      await sync(services, row, source)
      return json({ refreshed: true })
    }
    return missing()
  } catch (error) {
    if (error instanceof SourceProblem) return json({ error: 'service', message: error.message }, error.status)
    throw error
  }
}
