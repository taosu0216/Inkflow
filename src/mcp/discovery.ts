import { legacyVersions, modernVersion, serverInfo } from './guide'
import { escape } from './readable'

/** Files that tell agents what this deployment offers. They carry the origin they were requested from. */
const pages = ['', 'start', 'agents', 'pricing', 'page', 'document', 'board', 'bundle', 'data', 'comments', 'release', 'sdk']
const summary = '墨流是人和 AI 助手一起做网页、文档和白板的工具。每件作品有草稿和公开版，做完就有一个可以分享、评论和多人编辑的链接。'
const registryName = (origin: string) => new URL(origin).hostname.split('.').reverse().join('.') + '/inkflow'

function serverCard(origin: string) {
  return {
    $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
    name: registryName(origin), version: serverInfo.version, title: 'Inkflow 墨流',
    description: 'Create, edit, comment on and publish web pages, documents and whiteboards with people.',
    websiteUrl: origin + '/docs/agents', repository: { url: 'https://github.com/taosu0216/Inkflow', source: 'github' },
    remotes: [{ type: 'streamable-http', url: origin + '/mcp', supportedProtocolVersions: [modernVersion, ...legacyVersions] }],
  }
}

function catalog(origin: string) {
  const { hostname } = new URL(origin)
  const entry = (name: string, type: string, path: string, displayName: string) => ({ identifier: 'urn:air:' + hostname + ':inkflow:' + name, displayName, type, url: origin + path })
  return {
    specVersion: '1.0', host: { displayName: 'Inkflow 墨流', identifier: 'did:web:' + hostname },
    entries: [
      entry('mcp', 'application/mcp-server-card+json', '/mcp/server-card', 'Inkflow MCP'),
      entry('openapi', 'application/vnd.oai.openapi+json', '/openapi.json', 'Inkflow HTTP API'),
      entry('skill', 'text/markdown', '/.well-known/agent-skills/inkflow/SKILL.md', 'Inkflow agent skill'),
      entry('llms', 'text/plain', '/llms.txt', 'Inkflow guide for agents'),
    ],
  }
}

export function discovery(origin: string, path: string): Response | undefined {
  const open = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' }
  const send = (body: unknown, type: string) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { headers: { ...open, 'Content-Type': type } })
  if (path === '/mcp/server-card' || path === '/.well-known/mcp/server-card.json') return send(serverCard(origin), 'application/mcp-server-card+json')
  if (path === '/.well-known/ai-catalog.json') return send(catalog(origin), 'application/json')
  // One rule for every agent. Published works stay out of search results through X-Robots-Tag, which a crawler must be able to read.
  if (path === '/robots.txt') return send('User-agent: *\nDisallow: /api/\nDisallow: /room/\n\nSitemap: ' + origin + '/sitemap.xml\n', 'text/plain; charset=utf-8')
  if (path === '/sitemap.xml') return send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [origin + '/', ...pages.map(page => origin + '/docs' + (page && '/' + page))].map(url => '  <url><loc>' + escape(url) + '</loc></url>\n').join('') + '</urlset>\n', 'application/xml; charset=utf-8')
}

export const pageLinks = [
  '</llms.txt>; rel="alternate"; type="text/plain"', '</docs>; rel="help"', '</openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"',
].join(', ')

type Page = { title: string; description: string; html: string; head?: string }
export function homePage(origin: string): Page {
  const data = {
    '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Inkflow 墨流', url: origin + '/', description: summary,
    applicationCategory: 'BusinessApplication', operatingSystem: 'Web', inLanguage: 'zh-CN', isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY', url: origin + '/docs/pricing' },
    featureList: ['多人文档', '多人白板', '交互网页', '评论', '版本记录', 'MCP 服务', '命令行工具'],
    softwareHelp: { '@type': 'CreativeWork', url: origin + '/docs' }, sameAs: ['https://github.com/taosu0216/Inkflow'],
  }
  return {
    title: 'Inkflow 墨流 · 人和 AI 助手一起做网页、文档和白板', description: summary,
    head: `<link rel="canonical" href="${origin}/"><script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`,
    html: `<h1>Inkflow 墨流</h1><p>${summary}</p>
<p>Inkflow lets people and AI agents make web pages, documents and whiteboards together, then share one link for comments and live editing.</p>
<h2>能做什么</h2><ul><li>多人文档：方案、报告、会议记录，句子里可以放选项请人拍板。</li><li>多人白板：流程图、结构图、便签讨论。</li><li>交互网页：单页工具、React 组件，或上传构建好的多页网站。</li><li>评论、版本记录，以及和草稿分开的公开版。</li></ul>
<h2>费用</h2><p>免费使用，没有付费版。<a href="/docs/pricing">查看容量限制</a></p>
<h2>说明</h2><ul><li><a href="/docs/start">做第一件作品</a></li><li><a href="/docs/agents">连接 AI 助手：命令行、技能和 MCP</a></li><li><a href="/docs">全部文档</a></li><li><a href="https://github.com/taosu0216/Inkflow">源代码</a></li></ul>
<h2>给 AI 助手</h2><p>先读 <a href="/llms.txt">/llms.txt</a>。能执行命令时运行 <code>inkflow help</code>。MCP 地址是 <code>${origin}/mcp</code>，HTTP 接口见 <a href="/openapi.json">/openapi.json</a>，全部入口见 <a href="/.well-known/ai-catalog.json">/.well-known/ai-catalog.json</a>。</p>`,
  }
}

export function draftPage(origin: string, id: string): Page {
  return {
    title: '草稿 · Inkflow 墨流', description: '这是一份墨流草稿，只有获得授权的人能打开。',
    html: `<h1>这是一份草稿</h1><p>只有获得授权的人能打开。请在浏览器里登录，或向作者索取邀请链接。</p>
<h2>给 AI 助手</h2><p>不要抓取这个网页，内容不在这里。请运行 <code>inkflow show ${escape(origin + '/room/' + id)}</code>，或连接 MCP 后调用 read_composition 或 read_room，room 填 <code>${escape(id)}</code>。用法见 <a href="/llms.txt">/llms.txt</a>。</p>`,
  }
}

/**
 * Put the answer into the first response. The application replaces it as soon as it starts,
 * so people see it only on a slow connection or without scripts.
 */
export function fill(shell: string, { title, description, html, head = '' }: Page) {
  const meta = `<title>${escape(title)}</title><meta name="description" content="${escape(description)}">` +
    `<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">` + head +
    '<style>.ink-plain{max-width:44rem;margin:0 auto;padding:12vh 24px 60px;font:16px/1.75 system-ui,sans-serif;color:#1a1b1e;animation:ink-plain .25s 1.2s both}.ink-plain :is(td,th){border:1px solid #ddd;padding:4px 10px;text-align:left}.ink-plain pre{overflow:auto}.ink-plain blockquote{margin:1em 0;padding-left:1em;white-space:pre-wrap}@keyframes ink-plain{from{opacity:0}}</style>' +
    '<noscript><style>.ink-plain{animation:none}</style></noscript>'
  return shell.replace(/<title>[\s\S]*?<\/title>/, () => meta).replace('<!--content-->', () => '<main class="ink-plain">' + html + '</main>')
}
