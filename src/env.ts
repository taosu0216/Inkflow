export type Env = {
  ASSETS: Fetcher
  ROOMS: DurableObjectNamespace
  DB: D1Database
  BUNDLES: R2Bucket
  LOADER?: WorkerLoader
  ROOM_CREATE_KEY?: string
  CONNECTOR_CIPHER?: string
  INKFLOW_OAUTH?: string
}
