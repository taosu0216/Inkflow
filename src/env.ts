export type Env = {
  ASSETS: Fetcher
  ROOMS: DurableObjectNamespace
  DB: D1Database
  BUNDLES: R2Bucket
  LOADER?: WorkerLoader
  ROOM_CREATE_KEY?: string
  CONNECTOR_CIPHER?: string
  /** The connector gateway, when the deployment runs one, and the password it was set up with. */
  CONNECTORS?: Fetcher
  CONNECTORS_TOKEN?: string
  INKFLOW_OAUTH?: string
  /** The Google application of the connectors, never the one which signs people in to the site. */
  CONNECTORS_GOOGLE_CLIENT_ID?: string
  CONNECTORS_GOOGLE_CLIENT_SECRET?: string
  /** Which services that application is registered for, separated by commas. Without it, all of them. */
  CONNECTORS_GOOGLE_SERVICES?: string
  /** Signs session cookies and codes. */
  BETTER_AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  RESEND_API_KEY?: string
  MAIL_FROM?: string
  /** The addresses of a deployment, separated by commas. */
  INKFLOW_SITE?: string
  LIMITER?: RateLimit
}
