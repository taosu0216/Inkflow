import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRegistry } from '../src/connectors'
import { createGateway } from '../src/gateway'
import { handleMcp } from '../src/mcp'
import { memoryDatabase } from './memory-db'

const origin = 'https://ink.test'
async function setup() {
  const db = memoryDatabase()
  const app = createGateway(() => ({
    db, registry: createRegistry([]), mcp: handleMcp, assets: async () => new Response('page'),
    rooms: { dispatch: async () => Response.json({}) },
  }))
  const send = (path: string, body?: object, headers: Record<string, string> = {}) => app.request(origin + path, {
    method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) })
  const person = async (name: string) => {
    const made = await send('/api/session', { name })
    const info = await made.json() as { workspaces: { id: string }[] }
    return { Cookie: made.headers.get('set-cookie')!.split(';')[0], space: info.workspaces[0].id }
  }
  const { Cookie, space } = await person('所有者')
  return { app, db, send, person, owner: { Cookie }, space }
}

describe('助手登录', () => {
  it('批准前没有凭证，批准后只能领取一次，凭证只能访问选中的空间', async () => {
    const { send, owner, space } = await setup()
    const login = await (await send('/api/agent-login', { name: '写作助手' })).json() as Record<string, string>
    expect(login.url).toBe(origin + '/#agent=' + login.code)
    expect(login.url).not.toContain(login.device)
    const collect = () => send('/api/agent-login/token', { device: login.device })
    expect((await collect()).status).toBe(202)
    // The code on screen is not a credential.
    expect((await send('/api/agent-login/token', { device: login.code })).status).toBe(400)
    expect(await (await send('/api/agent-login?code=' + login.code, undefined, owner)).json()).toEqual({ code: login.code, name: '写作助手', site: null })
    expect((await send('/api/agent-login/approve', { code: login.code, workspace: space }, owner)).status).toBe(200)
    const granted = await Promise.all([collect(), collect()])
    expect(granted.map(item => item.status).sort()).toEqual([200, 404])
    const { token } = await granted.find(item => item.ok)!.json() as { token: string }
    const session = await (await send('/api/session', undefined, { Authorization: 'Bearer ' + token })).json() as { workspaces: { id: string }[] }
    expect(session.workspaces.map(item => item.id)).toEqual([space])
  })

  it('拒绝、过期、他人的空间和用助手凭证自行批准都不会得到授权', async () => {
    const { send, db, owner, space, person } = await setup()
    const begin = async () => await (await send('/api/agent-login', {})).json() as Record<string, string>
    const refused = await begin()
    expect((await send('/api/agent-login/refuse', { code: refused.code }, owner)).status).toBe(200)
    expect((await send('/api/agent-login/token', { device: refused.device })).status).toBe(404)
    const login = await begin(), stranger = await person('外人')
    const approve = (headers: Record<string, string>, workspace = space) => send('/api/agent-login/approve', { code: login.code, workspace }, headers)
    expect((await approve({})).status).toBe(403)
    expect((await approve({ Cookie: stranger.Cookie })).status).toBe(403)
    const { token } = await (await send('/api/workspaces/' + space + '/tokens', { name: '旧助手' }, owner)).json() as { token: string }
    expect((await approve({ Authorization: 'Bearer ' + token })).status).toBe(403)
    expect((await approve({ ...owner, Origin: 'https://evil.test' })).status).toBe(403)
    await db.run('UPDATE agent_logins SET expires=unixepoch()-1')
    expect((await approve(owner)).status).toBe(404)
    expect((await send('/api/agent-login/token', { device: login.device })).status).toBe(404)
  })

  it('批准后失去空间权限的人不能让助手继续进入', async () => {
    const { send, db, owner, space } = await setup()
    const login = await (await send('/api/agent-login', {})).json() as Record<string, string>
    await send('/api/agent-login/approve', { code: login.code, workspace: space }, owner)
    await db.run('DELETE FROM members WHERE workspace=?', space)
    expect((await send('/api/agent-login/token', { device: login.device })).status).toBe(404)
  })
})

describe('MCP 客户端登录', () => {
  const redirect = 'http://127.0.0.1:4000/callback'
  async function start() {
    const site = await setup(), verifier = randomBytes(32).toString('base64url')
    const registered = await (await site.send('/oauth/register', { client_name: '编辑器', redirect_uris: [redirect] })).json() as { client_id: string }
    const query = (changes: Record<string, string> = {}) => new URLSearchParams({
      client_id: registered.client_id, redirect_uri: redirect, response_type: 'code', state: 'abc', resource: origin + '/mcp',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...changes,
    })
    const authorize = (changes?: Record<string, string>) => site.app.request(origin + '/oauth/authorize?' + query(changes), { headers: { 'Sec-Fetch-Site': 'cross-site' } })
    const exchange = (changes: Record<string, string>) => site.app.request(origin + '/oauth/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id: registered.client_id, redirect_uri: redirect, code_verifier: verifier, ...changes }).toString(),
    })
    return { ...site, authorize, exchange }
  }

  it('没有登录时说明去哪里登录，批准后换到能用的凭证', async () => {
    const { send, app, owner, space, authorize, exchange } = await start()
    const refused = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' })
    expect(refused.status).toBe(401)
    const metadata = /resource_metadata="([^"]+)"/.exec(refused.headers.get('WWW-Authenticate')!)![1]
    const { resource, authorization_servers } = await (await app.request(metadata)).json() as { resource: string; authorization_servers: string[] }
    expect(resource).toBe(origin + '/mcp')
    const server = await (await app.request(authorization_servers[0] + '/.well-known/oauth-authorization-server')).json() as Record<string, unknown>
    expect(server).toMatchObject({ issuer: origin, code_challenge_methods_supported: ['S256'] })

    // The client may listen on another free port next time.
    const moved = 'http://127.0.0.1:5123/callback'
    const page = await authorize({ redirect_uri: moved })
    expect(page.status).toBe(302)
    const code = page.headers.get('Location')!.split('#agent=')[1]
    expect((await exchange({ code, redirect_uri: moved })).status).toBe(400)
    const { redirect } = await (await send('/api/agent-login/approve', { code, workspace: space }, owner)).json() as { redirect: string }
    const back = new URL(redirect)
    expect([back.origin, back.searchParams.get('state'), back.searchParams.get('iss')]).toEqual(['http://127.0.0.1:5123', 'abc', origin])
    const issued = { code: back.searchParams.get('code')!, redirect_uri: moved }
    const { access_token } = await (await exchange(issued)).json() as { access_token: string }
    expect((await exchange(issued)).status).toBe(400)
    const call = (token: string) => send('/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } }, { Authorization: 'Bearer ' + token })
    expect(await (await call(access_token)).json()).toMatchObject({ result: { instructions: expect.stringContaining('guide') } })
    const revoked = await call('ink_' + 'a'.repeat(43))
    expect([revoked.status, revoked.headers.has('WWW-Authenticate')]).toEqual([401, true])
  })

  it('校验口令、返回地址和目标站点，拒绝后只告诉客户端结果', async () => {
    const { send, owner, space, authorize, exchange } = await start()
    for (const changes of [{ redirect_uri: 'https://evil.test/callback' }, { redirect_uri: 'http://127.0.0.1:4000/other' }, { client_id: 'x' },
      { code_challenge_method: 'plain' }, { response_type: 'token' }, { resource: 'https://other.test/mcp' }]) {
      expect((await authorize(changes as unknown as Record<string, string>)).status).toBe(400)
    }
    for (const uri of ['http://evil.test/cb', 'javascript:alert(1)', 'data:text/html,x', 'https://a.test/#x', 'https://u:p@a.test/']) {
      expect((await send('/oauth/register', { redirect_uris: [uri] })).status).toBe(400)
    }
    expect((await send('/oauth/register', { client_name: '编辑器', redirect_uris: ['cursor://anysphere.cursor-mcp/oauth/callback'] })).status).toBe(201)
    const approve = async (choice: string) => {
      const code = (await authorize()).headers.get('Location')!.split('#agent=')[1]
      const { redirect } = await (await send('/api/agent-login/' + choice, { code, workspace: space }, owner)).json() as { redirect: string }
      return new URL(redirect).searchParams
    }
    const code = (await approve('approve')).get('code')!
    expect((await exchange({ code, code_verifier: 'x'.repeat(43) })).status).toBe(400)
    // A code issued to an MCP client cannot be redeemed through the command-line endpoint.
    expect((await send('/api/agent-login/token', { device: code })).status).toBe(404)
    const refused = await approve('refuse')
    expect([refused.get('error'), refused.has('code')]).toEqual(['access_denied', false])
  })
})
