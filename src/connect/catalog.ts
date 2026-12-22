/**
 * Services with a one-click sign-in: each one's own hosted MCP address. Add or remove a line to change
 * the row of icons. An entry belongs here only when its public metadata announces automatic
 * registration, which does not promise that it accepts this site's callback. Checked 2026-12-22.
 */
export const catalog: { service: string; label: string; url: string }[] = [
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
  { service: 'cloudflare', label: 'Cloudflare', url: 'https://mcp.cloudflare.com/mcp' },
  { service: 'supabase', label: 'Supabase', url: 'https://mcp.supabase.com/mcp' },
  { service: 'neon', label: 'Neon', url: 'https://mcp.neon.tech/mcp' },
]
