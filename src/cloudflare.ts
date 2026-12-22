import type { Env } from './env'
import type { BlobStore, RoomProvider } from './platform'
import { cloudDatabase } from './d1'
import { createRuntime } from './functions'

export function cloudflare(env: Env) {
  return {
    runtime:env.LOADER?createRuntime(env.LOADER):undefined,
    creationKey:env.ROOM_CREATE_KEY,
    cipher:env.CONNECTOR_CIPHER,
    oauth:env.INKFLOW_OAUTH,
    db:cloudDatabase(env.DB),
    rooms:{dispatch:(id,_op,request)=>env.ROOMS.getByName(id).fetch(request)} satisfies RoomProvider,
    assets:(request:Request)=>env.ASSETS.fetch(request),
    storage:{
      async get(key) {
        const result=await env.BUNDLES.get(key)
        return result?new Uint8Array(await result.arrayBuffer()):null
      },
      async open(key,range) {return (await env.BUNDLES.get(key,range?{range}:undefined))?.body??null},
      async put(key,data) {await env.BUNDLES.put(key,data)},
      async delete(key) {await env.BUNDLES.delete(key)},
    } satisfies BlobStore,
  }
}
