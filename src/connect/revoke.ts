/** Taking approvals back at their service, also after the account here is gone. */
import { binding, providers, type Provider, type Tokens } from '../oauth-provider'
import type { Database, Statement } from '../platform'
import type { Sender } from '../remote'
import type { Services } from '../services'
import { vault } from '../vault'
import { ofApp } from './catalog'
import { direct, heard } from './direct'
import { guarded } from './discover'

/** As long as anything is kept of a deleted account. */
const kept = 7 * 86400
type Later = { provider: Pick<Provider, 'revokeUrl' | 'clientId' | 'clientSecret' | 'auth'>; tokens: Tokens }

/** What to keep of a person's approvals, as statements for the batch which deletes their account. */
export async function leaving(services: Services, person: string, origin: string): Promise<Statement[]> {
  const db = services.db!
  if (!services.cipher) return []
  const grants = await db.all<{ id: string; provider: string; binding: string; credentials: string }>(
    'SELECT id,provider,binding,credentials FROM oauth_grants WHERE owner=?', person)
  const box = await vault(services.cipher), registered = providers(services.oauth, origin), found = direct(services, origin)
  const statements: Statement[] = []
  for (const grant of grants) {
    try {
      const provider = registered.find(item => item.id === grant.provider) ?? await found.discovered(grant.provider)
      if (!provider?.revokeUrl || grant.binding !== await binding(provider) || await othersUse(db, grant.id, person)) continue
      const { access, refresh } = await box.open<Tokens>(grant.id, grant.credentials)
      // One token is enough: taking back the one which renews ends the other with it.
      const later: Later = {
        provider: { revokeUrl: provider.revokeUrl, clientId: provider.clientId, clientSecret: provider.clientSecret, auth: provider.auth },
        tokens: refresh ? { access: '', refresh } : { access },
      }
      const id = crypto.randomUUID()
      statements.push(['INSERT INTO revocations(id,sealed) VALUES(?,?)', id, await box.lock(id, later)])
    } catch { /* What cannot be read cannot be handed back, and must not keep anyone from leaving. */ }
  }
  return statements
}

/** Google takes back everything an application holds for one sign-in, which another person here may be using. */
async function othersUse(db: Database, grant: string, person: string) {
  return !!await db.one('SELECT 1 AS found FROM direct_accounts a JOIN direct_accounts b ON b.label=a.label AND b.owner<>? AND b.ready=1 ' +
    'WHERE a.grant_id=? AND a.service IN (SELECT value FROM json_each(?)) AND b.service IN (SELECT value FROM json_each(?)) LIMIT 1',
  person, grant, JSON.stringify(ofApp('google')), JSON.stringify(ofApp('google')))
}

/** Hands back what deleted accounts left, and drops what has been kept for too long. */
export async function retryRevocations(services: Services, origin: string, send?: Sender) {
  const db = services.db
  if (!db || !services.cipher) return
  await db.run('DELETE FROM revocations WHERE created<=unixepoch()-?', kept)
  const rows = await db.all<{ id: string; sealed: string }>('SELECT id,sealed FROM revocations ORDER BY tried LIMIT 20')
  const box = await vault(services.cipher), out = guarded(origin, send)
  await Promise.all(rows.map(async row => {
    let done = true
    try {
      const { provider, tokens } = await box.open<Later>(row.id, row.sealed)
      done = await heard(out, provider as Provider, tokens)
    } catch { /* It no longer opens, so it is of no use to anyone. */ }
    await db.run(done ? 'DELETE FROM revocations WHERE id=?' : 'UPDATE revocations SET tried=unixepoch() WHERE id=?', row.id)
  }))
}
