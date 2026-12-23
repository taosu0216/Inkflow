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

/** Operation names below were each read from the service's own tool list or its documentation. One which a
 * service no longer has is simply never matched. */
export const catalog: Listed[] = [
  google('gmail', 'Gmail', 'gmailmcp', ['gmail.readonly'], [
    ['search_threads', '搜索邮件', '按关键词查邮件会话。'], ['get_thread', '读整个会话', '读一个会话里的全部邮件。'],
    ['get_message', '读一封邮件', '按编号读一封邮件。'], ['list_labels', '标签列表', '邮箱里的全部标签。'], ['list_drafts', '草稿列表', '还没发出的邮件。'],
  ]),
  google('googlecalendar', 'Google 日历', 'calendarmcp', ['calendar.calendarlist.readonly', 'calendar.events.readonly', 'calendar.events.freebusy'], [
    ['list_events', '日程列表', '列出一个日历里的日程。'], ['search_events', '搜索日程', '在主日历里按内容查日程。'],
    ['get_event', '看一个日程', '按编号读一个日程。'], ['list_calendars', '我的日历', '列出你订阅的日历。'], ['suggest_time', '找空闲时间', '找一个日历里还空着的时段。'],
  ]),
  { service: 'linear', label: 'Linear', url: 'https://mcp.linear.app/mcp', featured: [
    ['list_issues', '任务列表', '按条件列出任务。'], ['get_issue', '看一个任务', '读一个任务的详情。'],
    ['list_projects', '项目列表', '列出项目。'], ['list_comments', '看评论', '读任务或项目下的评论。'],
    ['list_cycles', '周期列表', '列出团队的周期。'], ['list_documents', '文档列表', '列出文档。'],
    ['list_teams', '团队列表', '列出团队。'], ['list_users', '成员列表', '列出成员。'],
    ['save_issue', '新建或修改任务', '新建任务，或改已有任务。'], ['save_comment', '写评论', '发评论或修改评论。'],
  ] },
  { service: 'notion', label: 'Notion', url: 'https://mcp.notion.com/mcp', featured: [
    ['notion-search', '搜索页面', '按标题或内容查页面和数据库。'], ['notion-fetch', '读一个页面', '读页面或数据库的内容。'],
    ['notion-query-data-sources', '查数据库', '按条件查数据库里的行。'], ['notion-get-comments', '看评论', '读页面上的评论。'],
    ['notion-get-users', '成员列表', '列出工作区成员。'], ['notion-create-pages', '新建页面', '新建一个或多个页面。'],
    ['notion-update-page', '修改页面', '改页面的内容和属性。'], ['notion-create-comment', '写评论', '在页面上发评论。'],
  ] },
  { service: 'atlassian', label: 'Atlassian', url: 'https://mcp.atlassian.com/v1/mcp/authv2' },
  { service: 'figma', label: 'Figma', url: 'https://mcp.figma.com/mcp' },
  { service: 'canva', label: 'Canva', url: 'https://mcp.canva.com/mcp' },
  { service: 'airtable', label: 'Airtable', url: 'https://mcp.airtable.com/mcp' },
  { service: 'intercom', label: 'Intercom', url: 'https://mcp.intercom.com/mcp' },
  { service: 'stripe', label: 'Stripe', url: 'https://mcp.stripe.com' },
  { service: 'sentry', label: 'Sentry', url: 'https://mcp.sentry.dev/mcp', featured: [
    ['search_issues', '搜索问题', '按条件查错误和问题。'], ['get_issue_details', '问题详情', '读一个问题的堆栈和现状。'],
    ['find_organizations', '组织列表', '列出你能访问的组织。'], ['find_projects', '项目列表', '列出组织里的项目。'],
    ['find_releases', '版本列表', '列出发布过的版本。'], ['get_trace_details', '链路详情', '看一条请求链路的概况。'],
  ] },
  { service: 'posthog', label: 'PostHog', url: 'https://mcp.posthog.com/mcp' },
  { service: 'vercel', label: 'Vercel', url: 'https://mcp.vercel.com', featured: [
    ['list_projects', '项目列表', '列出团队的项目。'], ['list_deployments', '部署记录', '列出一个项目的部署。'],
    ['get_deployment', '部署详情', '看一次部署的状态。'], ['get_runtime_errors', '运行错误', '按类别汇总运行时错误。'],
    ['get_runtime_logs', '运行日志', '查项目或部署的日志。'], ['list_teams', '团队列表', '列出你的团队。'],
  ] },
  { service: 'railway', label: 'Railway', url: 'https://mcp.railway.com', featured: [
    ['list-projects', '项目列表', '列出你的项目。'], ['environment-status', '服务是否正常', '看一个环境里各服务的状态。'],
    ['list-deployments', '部署记录', '列出最近的部署。'], ['get-deployment-diagnosis', '部署失败原因', '看一次失败部署的分析。'],
    ['list-services', '服务和环境', '列出项目里的服务和环境。'], ['get-bill', '账单', '看本期用量和费用。'],
    ['redeploy', '重新部署', '用上次的版本再部署一次。'], ['restart-service', '重启服务', '原地重启正在运行的服务。'],
  ] },
  { service: 'cloudflare', label: 'Cloudflare', url: 'https://mcp.cloudflare.com/mcp' },
  { service: 'supabase', label: 'Supabase', url: 'https://mcp.supabase.com/mcp' },
  { service: 'neon', label: 'Neon', url: 'https://mcp.neon.tech/mcp' },
]

export const listedAt = (url: string) => catalog.find(item => item.url === new URL(url).href.replace(/\/$/, '') || item.url === url)
export const ofApp = (app: App) => catalog.filter(item => item.app === app).map(item => item.service)
