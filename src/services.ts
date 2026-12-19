import type { Registry } from './connectors'
import type { RunFunction } from './functions-host'
import type { Identity } from './identity'
import type { Database, BlobStore, RoomProvider, Metadata } from './platform'

export interface Services {
  creationKey?: string
  rooms: RoomProvider
  db?: Database
  storage?: BlobStore
  registry: Registry
  cipher?: string
  oauth?: string
  runtime?: RunFunction
  assets: (req:Request)=>Promise<Response>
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
