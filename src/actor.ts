import { digest, forbidden, invalid, json, missing, payload } from './http'
import { authorization } from './identity'
import type { Metadata } from './platform'
import type { RequestScope } from './services'

/** Stable only for this artifact. Guest IDs are device preferences, never proof of membership. */
export async function actor(scope:RequestScope,state:Metadata,viewer:string) {
  const {id,reader,services:{db},user}=scope
  const member=user&&db?await authorization(db,user,'room',id):null
  const principal=member&&user?'member:'+user.id:'viewer:'+viewer
  const opaque=await digest(id+':'+principal)
  return {
    id:opaque.replaceAll('+','-').replaceAll('/','_').replaceAll('=',''),
    role:member?.role??(!reader&&state.access?state.access:'visitor'),
    member:!!member,
    mode:reader?'published':'preview',
  }
}

export async function actorEndpoint(scope:RequestScope) {
  const {viewer}=await payload(scope.req)
  if(typeof viewer!=='string'||!/^[-\w]{16,128}$/.test(viewer)) return invalid()
  const meta=await scope.meta()
  if(!meta||scope.reader&&!meta.publishedRevision) return missing()
  if(!scope.reader&&!meta.canRead) return forbidden()
  return json(await actor(scope,meta,viewer))
}
