/**
 * Services with a one-click sign-in: each one's own hosted MCP address. Add or remove a line to change
 * what the panel offers. Without `app`, an entry belongs here only when its public metadata announces
 * automatic registration, which does not promise that it accepts this site's callback. Checked 2026-12-22.
 */
export type App = 'google'
export type Listed = {
  service: string; label: string; url: string
  /** Signed in to with an application the deployment registered, because the server registers nobody itself.
   * Its tools are readable without a sign-in, so an entry with `app` is never taken as open. */
  app?: App; scopes?: string[]
  /** Those permissions only let tools which change nothing work, so the others are not listed. */
  readsOnly?: boolean
  /** The most used operations: name, Chinese title and one sentence. */
  featured?: [string, string, string][]
}

/** Where each application signs in. Fixed here, so that no address or parameter of it comes from elsewhere. */
export const apps: Record<App, { issuer: string; authorizationUrl: string; tokenUrl: string; revokeUrl: string }> = {
  google: {
    issuer: 'https://accounts.google.com', tokenUrl: 'https://oauth2.googleapis.com/token', revokeUrl: 'https://oauth2.googleapis.com/revoke',
    // Without these two Google gives no way to renew.
    authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?access_type=offline&prompt=consent',
  },
}

/** A Google Workspace server. Drive, Docs and Sheets have their own (drivemcp, docsmcp, sheetsmcp). */
const google = (service: string, label: string, host: string, scopes: string[], featured: Listed['featured']): Listed => ({
  service, label, url: 'https://' + host + '.googleapis.com/mcp/v1', app: 'google', readsOnly: true, featured,
  scopes: ['openid', 'email', ...scopes.map(scope => 'https://www.googleapis.com/auth/' + scope)],
})

export const catalog: Listed[] = [
  google('gmail', 'Gmail', 'gmailmcp', ['gmail.readonly'], [
    ['search_threads', '搜索邮件', '按关键词查邮件会话。'], ['get_thread', '读整个会话', '读一个会话里的全部邮件。'],
    ['get_message', '读一封邮件', '按编号读一封邮件。'], ['list_labels', '标签列表', '邮箱里的全部标签。'], ['list_drafts', '草稿列表', '还没发出的邮件。'],
  ]),
  google('googlecalendar', 'Google 日历', 'calendarmcp', ['calendar.calendarlist.readonly', 'calendar.events.readonly', 'calendar.events.freebusy'], [
    ['list_events', '日程列表', '列出一个日历里的日程。'], ['search_events', '搜索日程', '在主日历里按内容查日程。'],
    ['get_event', '看一个日程', '按编号读一个日程。'], ['list_calendars', '我的日历', '列出你订阅的日历。'], ['suggest_time', '找空闲时间', '找几个日历都有空的时段。'],
  ]),
  { service: 'linear', label: 'Linear', url: 'https://mcp.linear.app/mcp' },
  { service: 'notion', label: 'Notion', url: 'https://mcp.notion.com/mcp' },
  { service: 'atlassian', label: 'Atlassian', url: 'https://mcp.atlassian.com/v1/mcp/authv2' },
  { service: 'figma', label: 'Figma', url: 'https://mcp.figma.com/mcp' },
  { service: 'canva', label: 'Canva', url: 'https://mcp.canva.com/mcp' },
  { service: 'airtable', label: 'Airtable', url: 'https://mcp.airtable.com/mcp' },
  { service: 'intercom', label: 'Intercom', url: 'https://mcp.intercom.com/mcp' },
  { service: 'stripe', label: 'Stripe', url: 'https://mcp.stripe.com' },
  { service: 'sentry', label: 'Sentry', url: 'https://mcp.sentry.dev/mcp' },
  { service: 'posthog', label: 'PostHog', url: 'https://mcp.posthog.com/mcp' },
  { service: 'vercel', label: 'Vercel', url: 'https://mcp.vercel.com' },
  { service: 'railway', label: 'Railway', url: 'https://mcp.railway.com' },
  { service: 'cloudflare', label: 'Cloudflare', url: 'https://mcp.cloudflare.com/mcp' },
  { service: 'supabase', label: 'Supabase', url: 'https://mcp.supabase.com/mcp' },
  { service: 'neon', label: 'Neon', url: 'https://mcp.neon.tech/mcp' },
]

export const listedAt = (url: string) => catalog.find(item => item.url === new URL(url).href.replace(/\/$/, '') || item.url === url)
export const ofApp = (app: App) => catalog.filter(item => item.app === app).map(item => item.service)
