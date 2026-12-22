import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createRegistry } from '../src/connectors'
import type { Project } from '../src/domain'
import { createGateway } from '../src/gateway'
import { handleMcp } from '../src/mcp'
import { readable } from '../src/mcp/readable'
import { composeNative } from '../src/native'
import { memoryDatabase } from './memory-db'

/** Requirement numbers refer to the AgentReady standard 2.0.1, https://agentready.org */
const origin = 'https://ink.test', id = '6e431003-a01c-42c9-863b-6492ed94fe18'
function site(published?: Project, failure = 404) {
  const db = memoryDatabase()
  const app = createGateway(() => ({
    db, registry: createRegistry([]), mcp: handleMcp,
    rooms: { dispatch: async () => published ? Response.json(published) : Response.json({ error: 'not_found' }, { status: failure }) },
    assets: async request => {
      const path = new URL(request.url).pathname, file = path === '/index.html' ? 'index.html' : 'public' + path
      return existsSync(file) ? new Response(readFileSync(file), { headers: { ETag: 'x' } }) : new Response(null, { status: 404 })
    },
  }))
  return (path: string, headers: Record<string, string> = {}) => app.request(origin + path, { headers: { 'User-Agent': 'Claude-User/1.0', ...headers } })
}
const html = (body: string): Project => ({ title: '周末路线', kind: 'html', files: { 'index.html': body } })

describe('AgentReady：能被找到', () => {
  it('AR-FIND-01、03：所有助手适用同一条规则，网站地图里的网页都能打开并带有正文', async () => {
    const get = site(), robots = await (await get('/robots.txt')).text()
    expect(robots.match(/User-agent:/g)).toHaveLength(1)
    expect(robots).not.toMatch(/Disallow: \/(?:p\/|docs)?\s*$/m)
    const sitemap = await (await get(/Sitemap: https:\/\/ink\.test(\S+)/.exec(robots)![1])).text()
    const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => new URL(url).pathname)
    expect(urls.length).toBeGreaterThan(8)
    for (const path of urls) {
      const response = await get(path), text = (await response.text()).replace(/<(style|script)[\s\S]*?<\/\1>|<[^>]+>/g, '')
      expect([path, response.status, response.headers.get('Content-Type')]).toEqual([path, 200, 'text/html; charset=utf-8'])
      expect(text.length, path).toBeGreaterThan(300)
    }
  })
  it('AR-FIND-04、ACT-02、03、04：入口清单里的每一项都能打开，MCP 说明卡指向真正的服务', async () => {
    const get = site(), { entries } = await (await get('/.well-known/ai-catalog.json')).json() as { entries: { url: string; type: string; identifier: string }[] }
    for (const { url } of entries) expect([url, (await get(new URL(url).pathname)).status]).toEqual([url, 200])
    const card = await (await get('/mcp/server-card')).json() as { name: string; description: string; remotes: { url: string }[] }
    expect(card.name).toBe('test.ink/inkflow')
    expect(card.description.length).toBeLessThanOrEqual(100)
    expect((await get(new URL(card.remotes[0].url).pathname)).status).toBe(401)
  })
})

describe('AgentReady：能被读懂', () => {
  it('AR-READ-01、03、06、07、08：首页不运行脚本就有介绍、费用、结构化信息和通向说明的链接', async () => {
    const response = await site()('/'), page = await response.text()
    expect(page).toContain('<title>inkFlow')
    expect(page.replace(/<style>[\s\S]*?<\/style>|<[^>]+>/g, '')).toContain('几个人和几个 agent，一起做文档、白板和网页')
    const files = [...page.matchAll(/(?<=src="|url\()\/home\/[\w/]+\.\w+/g)]
    expect(files.length).toBeGreaterThan(20)
    for (const [file] of files) expect(existsSync('public' + file), file).toBe(true)
    // Every command and address on the page names the site it is served from.
    expect(page).toContain('claude mcp add --transport http inkflow ' + origin + '/mcp')
    expect(page).not.toContain('{origin}')
    for (const link of ['/docs/start', '/docs/agents', '/docs/pricing', '/llms.txt', '/openapi.json']) expect(page).toContain('href="' + link + '"')
    expect(JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(page)![1])).toMatchObject({ '@type': 'WebApplication', url: origin + '/' })
    expect(page.match(/<title>/g)).toHaveLength(1)
    expect(response.headers.get('Link')).toContain('/llms.txt')
    expect(response.headers.has('ETag')).toBe(false)
    expect(response.headers.has('X-Robots-Tag')).toBe(false)
  })
  it('AR-READ-01、09：公开作品的网页带有正文，也可以读取 Markdown', async () => {
    const get = site(composeNative({ title: '发布方案', kind: 'document', blocks: [
      { type: 'heading', level: 1, text: '周三发布' }, { type: 'paragraph', text: [{ text: '时间' }, { choice: { options: ['周三', '周五'] } }] },
      { type: 'table', rows: [['事项', '负责人'], ['备份', '甲']] }, { type: 'task', text: '通知客服', children: [{ type: 'bullet', text: '电话' }] }] }))
    const response = await get('/p/' + id), page = await response.text()
    expect(response.status).toBe(200)
    expect(response.headers.get('X-Robots-Tag')).toContain('noindex')
    expect(page).toContain('<title>发布方案</title>')
    expect(page).toContain('<h1>周三发布</h1><p>时间（待选：周三 / 周五）</p><table><tr><th>事项</th>')
    const expected = '# 周三发布\n\n时间（待选：周三 / 周五）\n\n| 事项 | 负责人 |\n| --- | --- |\n| 备份 | 甲 |\n\n- [ ] 通知客服\n  - 电话\n'
    expect(await (await get('/p/' + id + '.md')).text()).toBe(expected)
    const negotiated = await get('/p/' + id, { Accept: 'text/markdown, text/html;q=0.8' })
    expect([negotiated.headers.get('Content-Type'), await negotiated.text()]).toEqual(['text/markdown; charset=utf-8', expected])
  })
  it('AR-READ-02：撤下的作品和不存在的网址返回 404，暂时出错返回 503，不冒充正常网页', async () => {
    const get = site()
    for (const path of ['/p/' + id, '/p/' + id + '.md', '/p/1', '/docs/nope', '/docs/nope.md', '/missing', '/guide/nope.md']) expect([path, (await get(path)).status]).toEqual([path, 404])
    expect((await site(undefined, 503)('/p/' + id)).status).toBe(503)
  })
  it('草稿网址不泄露内容，只告诉助手怎样取得授权', async () => {
    const page = await (await site(html('<h1>秘密</h1>'))('/room/' + id)).text()
    expect(page).toContain('inkflow show ' + 'https:&#47;&#47;'.replaceAll('&#47;', '/') + 'ink.test/room/' + id)
    expect(page).not.toContain('秘密')
  })
  it('作者的网页代码只留下文字，不能在站点网页里执行', async () => {
    const attack = '<title>x</title><h1>路线 &lt;img src=x onerror=alert(1)&gt;</h1><script>bad()</script><p onclick="bad()">海边 <b>散步</b></p><li>&#60;script&#62;x</li><svg><script>bad()</script></svg><scr<script>ipt>bad()</script>'
    const page = await (await site({ ...html(attack), title: '"><script>t()</script>$&' })('/p/' + id)).text()
    const body = /<main class="ink-plain">([\s\S]*?)<\/main>/.exec(page)![1]
    expect(body).toContain('<p>海边 散步</p>')
    expect(body.replace(/<\/?(?:h1|p|ul|li)>/g, '')).not.toContain('<')
    expect(page.match(/<script/g)).toEqual(['<script'])
    expect(page).toContain('$&#38;')
  })
  it('脚本画出来的作品如实说明，白板写出内容和连线', () => {
    expect(readable(html('<div id="root"></div><script>draw()</script>')).markdown).toBe('# 周末路线\n\n这是一件交互作品，内容在浏览器里运行后才会出现。请用能运行网页脚本的浏览器打开。\n')
    expect(readable(composeNative({ title: '流程', kind: 'board', shapes: [{ id: 'a', type: 'rect', x: 0, y: 0, text: '下单' }, { id: 'b', type: 'icon', icon: 'star', x: 300, y: 0 }, { id: 'c', type: 'arrow', from: 'a', to: 'b', text: '付款' }] })).markdown)
      .toBe('# 流程\n\n## 内容\n\n- 下单\n\n## 连线\n\n- 下单 → b（付款）\n')
  })
  it('很长或残缺的网页代码也能很快处理', () => {
    const started = performance.now()
    readable(html('<'.repeat(90_000)))
    readable(html('<script '.repeat(11_000)))
    readable(html('<!--'.repeat(22_000)))
    readable(html('<meta name=description '.repeat(4_000)))
    readable(html('<p>&'.repeat(22_000)))
    expect(performance.now() - started).toBeLessThan(800)
  })
})

describe('AgentReady：能动手操作', () => {
  it('技能目录的校验值与文件一致，npm 包、站点和仓库使用同一份技能', () => {
    const { skills: [skill] } = JSON.parse(readFileSync('public/.well-known/agent-skills/index.json', 'utf8'))
    const source = readFileSync('skills/inkflow/SKILL.md')
    expect(readFileSync('public' + skill.url)).toEqual(source)
    expect(readFileSync('packages/cli/skills/inkflow/SKILL.md')).toEqual(source)
    expect(skill.digest).toBe('sha256:' + createHash('sha256').update(source).digest('hex'))
  })
  it('AR-ACT-02：接口描述里的引用完整，每个地址都有对应的服务', async () => {
    const text = readFileSync('public/openapi.json', 'utf8'), api = JSON.parse(text)
    for (const [, path] of text.matchAll(/"\$ref": "#\/([^"]+)"/g)) expect(path.split('/').reduce((value, key) => value?.[key], api), path).toBeDefined()
    const ids = Object.values<Record<string, { operationId: string }>>(api.paths).flatMap(item => Object.values(item).flatMap(operation => operation.operationId ?? []))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(['startLogin', 'createComposition', 'patchComposition', 'publish']))
  })
})
