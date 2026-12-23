import type { AuthSettings } from './auth'
import { openConnector } from './connect/openconnector'
import type { Env } from './env'
import type { BlobStore, RoomProvider } from './platform'
import { cloudDatabase } from './d1'
import { createRuntime } from './functions'

// Without a signing secret of its own the site signs nobody in, rather than using a guessable one.
function authSettings(env: Env): AuthSettings|undefined {
  const {BETTER_AUTH_SECRET:secret,GOOGLE_CLIENT_ID:id,GOOGLE_CLIENT_SECRET:key,RESEND_API_KEY:mail,MAIL_FROM:from}=env
  if(!secret||secret.length<32) return
  return {
    database:env.DB,secret,site:env.INKFLOW_SITE,limiter:env.LIMITER,
    google:id&&key?{id,secret:key}:undefined,mail:mail&&from?{key:mail,from}:undefined,
  }
}

function gateway(env: Env) {
  const {CONNECTORS:binding,CONNECTORS_TOKEN:token,CONNECTOR_CIPHER:cipher}=env
  if(binding&&token&&cipher) return openConnector({db:cloudDatabase(env.DB),cipher,token,send:request=>binding.fetch(request)})
}

function apps(env: Env) {
  const {CONNECTORS_GOOGLE_CLIENT_ID:id,CONNECTORS_GOOGLE_CLIENT_SECRET:secret,CONNECTORS_GOOGLE_SERVICES:only}=env
  return id&&secret?{google:{id,secret,services:only?.split(',').map(name=>name.trim())}}:{}
}

export function cloudflare(env: Env) {
  return {
    apps:apps(env),
    gateway:gateway(env),
    runtime:env.LOADER?createRuntime(env.LOADER):undefined,
    creationKey:env.ROOM_CREATE_KEY,
    cipher:env.CONNECTOR_CIPHER,
    oauth:env.INKFLOW_OAUTH,
    db:cloudDatabase(env.DB),
    auth:authSettings(env),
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
      async purge(prefix) {
        // Deleted keys leave the listing, so asking again from the start walks through all of them.
        for(let page=await env.BUNDLES.list({prefix});page.objects.length;page=await env.BUNDLES.list({prefix})) {
          await env.BUNDLES.delete(page.objects.map(object=>object.key))
          if(!page.truncated) break
        }
      },
    } satisfies BlobStore,
  }
}
