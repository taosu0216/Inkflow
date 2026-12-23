import { legacyVersions, modernVersion, serverInfo } from './guide'
import { homeFonts, homeMarkup, homeStyle } from './home'
import { firstOutline, giveUp, recall, waitStyle, type Look } from '../waiting'
import { escape } from './readable'

/** Files that tell agents what this deployment offers. They carry the origin they were requested from. */
const pages = ['', 'start', 'agents', 'pricing', 'privacy', 'page', 'document', 'board', 'bundle', 'data', 'comments', 'release', 'sdk']
const summary = 'inkFlow 是人和 AI 助手一起做网页、文档和白板的工具。每件作品有草稿和公开版，做完就有一个可以分享、评论和多人编辑的链接。'
const registryName = (origin: string) => new URL(origin).hostname.split('.').reverse().join('.') + '/inkflow'

function serverCard(origin: string) {
  return {
    $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
    name: registryName(origin), version: serverInfo.version, title: 'inkFlow',
    description: 'Create, edit, comment on and publish web pages, documents and whiteboards with people.',
    websiteUrl: origin + '/docs/agents', repository: { url: 'https://github.com/taosu0216/Inkflow', source: 'github' },
    remotes: [{ type: 'streamable-http', url: origin + '/mcp', supportedProtocolVersions: [modernVersion, ...legacyVersions] }],
  }
}

function catalog(origin: string) {
  const { hostname } = new URL(origin)
  const entry = (name: string, type: string, path: string, displayName: string) => ({ identifier: 'urn:air:' + hostname + ':inkflow:' + name, displayName, type, url: origin + path })
  return {
    specVersion: '1.0', host: { displayName: 'inkFlow', identifier: 'did:web:' + hostname },
    entries: [
      entry('mcp', 'application/mcp-server-card+json', '/mcp/server-card', 'inkFlow MCP'),
      entry('openapi', 'application/vnd.oai.openapi+json', '/openapi.json', 'inkFlow HTTP API'),
      entry('skill', 'text/markdown', '/.well-known/agent-skills/inkflow/SKILL.md', 'inkFlow agent skill'),
      entry('llms', 'text/plain', '/llms.txt', 'inkFlow guide for agents'),
    ],
  }
}

export function discovery(origin: string, path: string): Response | undefined {
  const open = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' }
  const send = (body: unknown, type: string) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { headers: { ...open, 'Content-Type': type } })
  if (path === '/mcp/server-card' || path === '/.well-known/mcp/server-card.json') return send(serverCard(origin), 'application/mcp-server-card+json')
  if (path === '/.well-known/ai-catalog.json') return send(catalog(origin), 'application/json')
  // One rule for every agent. Published works stay out of search results through X-Robots-Tag, which a crawler must be able to read.
  if (path === '/robots.txt') return send('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /room/\n\nSitemap: ' + origin + '/sitemap.xml\n', 'text/plain; charset=utf-8')
  if (path === '/sitemap.xml') return send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [origin + '/', ...pages.map(page => origin + '/docs' + (page && '/' + page))].map(url => '  <url><loc>' + escape(url) + '</loc></url>\n').join('') + '</urlset>\n', 'application/xml; charset=utf-8')
}

export const pageLinks = [
  '</llms.txt>; rel="alternate"; type="text/plain"', '</docs>; rel="help"', '</openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"',
].join(', ')

type Page = { title: string; description: string; html: string; head?: string; complete?: boolean
  /** What people see until the application runs. The words above are for readers that never run it. */
  look?: Look; /** Read by the public, with nothing around the work. */ open?: boolean }
/** The site also answers with www in front. Search engines are told of one address only. */
export const mainAddress = (origin: string) => origin.replace('://www.', '://')
export function homePage(origin: string): Page {
  origin = mainAddress(origin)
  const image = origin + '/og.jpg'
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite', '@id': origin + '/#website', name: 'inkFlow', url: origin + '/', description: summary,
        inLanguage: 'zh-CN', publisher: { '@id': origin + '/#organization' },
      },
      {
        '@type': 'Organization', '@id': origin + '/#organization', name: 'inkFlow', url: origin + '/',
        logo: origin + '/inkflow.svg', sameAs: ['https://github.com/taosu0216/Inkflow'],
      },
      {
        '@type': 'WebApplication', '@id': origin + '/#app', name: 'inkFlow', url: origin + '/', description: summary,
        applicationCategory: 'BusinessApplication', operatingSystem: 'Web', inLanguage: 'zh-CN', isAccessibleForFree: true,
        image, screenshot: image,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY', url: origin + '/docs/pricing' },
        featureList: ['多人文档', '多人白板', '交互网页', '评论', '版本记录', 'MCP 服务', '命令行工具'],
        softwareHelp: { '@type': 'CreativeWork', url: origin + '/docs' },
        publisher: { '@id': origin + '/#organization' },
        sameAs: ['https://github.com/taosu0216/Inkflow'],
      },
    ],
  }
  return {
    title: 'inkFlow · 人和 AI 助手一起做网页、文档和白板', description: summary,
    head: `<link rel="canonical" href="${origin}/"><meta property="og:type" content="website"><meta property="og:site_name" content="inkFlow"><meta property="og:locale" content="zh_CN"><meta property="og:url" content="${origin}/"><meta property="og:image" content="${origin}/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="inkFlow 首页"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="inkFlow · 人和 AI 助手一起做网页、文档和白板"><meta name="twitter:description" content="${escape(summary)}"><meta name="twitter:image" content="${origin}/og.jpg">${homeFonts.map(url => `<link rel="preload" href="${url}" as="font" type="font/woff2" crossorigin>`).join('')}<style>${homeStyle}</style><script>if(/^#(?:agent|join|transfer)=/.test(location.hash))document.documentElement.classList.add('ink-app')</script><script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`,
    html: homeMarkup(origin), complete: true,
  }
}

export const editorPage: Page = {
  look: 'start', title: '新建作品 · inkFlow', description: '在 inkFlow 里新建网页、文档或白板。',
  html: '<h1>新建作品</h1><p>请用能运行脚本的浏览器打开编辑器。AI 助手请读 <a href="/llms.txt">/llms.txt</a>，用命令行或 MCP 新建作品。</p>',
}

export function draftPage(origin: string, id: string): Page {
  return {
    look: 'document', title: '草稿 · inkFlow', description: '这是一份 inkFlow 草稿，只有获得授权的人能打开。',
    html: `<h1>这是一份草稿</h1><p>只有获得授权的人能打开。请在浏览器里登录，或向作者索取邀请链接。</p>
<h2>给 AI 助手</h2><p>不要抓取这个网页，内容不在这里。请运行 <code>inkflow show ${escape(origin + '/room/' + id)}</code>，或连接 MCP 后调用 read_composition 或 read_room，room 填 <code>${escape(id)}</code>。用法见 <a href="/llms.txt">/llms.txt</a>。</p>`,
  }
}

/**
 * Put the answer into the first response. The application replaces it as soon as it starts. Until then people see
 * the outline of what they opened, and without scripts the answer itself.
 */
export function fill(shell: string, { title, description, html, head = '', complete, look, open }: Page) {
  const meta = `<title>${escape(title)}</title><meta name="description" content="${escape(description)}">` +
    `<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">` + head +
    '<style>.ink-plain{max-width:44rem;margin:0 auto;padding:12vh 24px 60px;font:16px/1.75 system-ui,sans-serif;color:#1a1b1e;animation:ink-plain .25s ' + (look ? '0s' : '1.2s') + ' both}.ink-plain :is(td,th){border:1px solid #ddd;padding:4px 10px;text-align:left}.ink-plain pre{overflow:auto}.ink-plain blockquote{margin:1em 0;padding-left:1em;white-space:pre-wrap}@keyframes ink-plain{from{opacity:0}}</style>' +
    (look ? '<style>' + waitStyle + '</style><script>' + giveUp + '</script>' : '') +
    '<noscript><style>html .ink-plain{display:block!important;animation:none}.ink-wait-all{display:none!important}</style></noscript>'
  const list = look && look !== 'start' && !open
  const wait = look ? firstOutline(look, !!list, !!open) + (list ? '<script>' + recall + '</script>' : '') : ''
  // web/shell/home/vite.config.ts lists here what the front page needs, so that it is asked for at once.
  const front = /<!--front([\s\S]*?)-->/.exec(shell)?.[1] ?? ''
  shell = shell.replace(/<!--front[\s\S]*?-->/, '')
  if (complete && front) shell = shell.replace(/<link rel="stylesheet"[^>]*>/, () => front)
  // A style sheet in the head would hold back the outline until it has arrived. The application still waits for it.
  if (look) {
    const sheets = shell.match(/<link rel="stylesheet"[^>]*>/g)?.join('') ?? ''
    shell = shell.replace(/<link rel="stylesheet"[^>]*>/g, '').replace('<!--content--></div>', () => '<!--content--></div>' + sheets)
  }
  return shell.replace(/<title>[\s\S]*?<\/title>/, () => meta).replace('<!--content-->', () => complete ? html : wait + '<main class="ink-plain">' + html + '</main>')
}
