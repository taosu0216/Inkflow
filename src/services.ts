import type { AuthSettings } from './auth'
import type { Gateway } from './connect/openconnector'
import type { Registry } from './connectors'
import type { RunFunction } from './functions-host'
import type { Identity } from './identity'
import type { Database, BlobStore, RoomProvider, Metadata } from './platform'

export interface Services {
  creationKey?: string
  rooms: RoomProvider
  db?: Database
  /** Signing in. Absent when the deployment has no secret for it. */
  auth?: AuthSettings
  storage?: BlobStore
  registry: Registry
  cipher?: string
  oauth?: string
  /** Applications the deployment registered for services which register nobody themselves. */
  apps?: Partial<Record<'google', { id: string; secret: string }>>
  /** The connector gateway of this deployment, when it runs one. */
  gateway?: Gateway
  runtime?: RunFunction
  assets: (req:Request)=>Promise<Response>
  /** Work that may finish after the answer has left. */
  later?: (work:Promise<unknown>)=>void
  mcp?: (req:Request,call:(req:Request)=>Promise<Response>)=>Promise<Response>
}

export type RequestScope = {
  req:Request
  services:Services
  user:Identity|null
  id:string
  reader:boolean
  headers:Headers
  meta:()=>Promise<Metadata|null>
}
