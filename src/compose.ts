import { conflict, forbidden, invalid, json, object, payload } from './http'
import { creation, forward, makeRoom } from './meta'
import { composeNative, describeNative } from './native'
import type { Snapshot } from './domain'
import type { Identity } from './identity'
import type { Services, RequestScope } from './services'

export async function compose(req:Request,services:Services,user:Identity|null) {
  const permit=await creation(req,services,user)
  if(!permit) return forbidden()
  let draft
  try { draft=composeNative(await req.json()) }
  catch { return invalid() }
  return makeRoom(req,services,permit,crypto.randomUUID(),draft)
}

// Reading human-editable JSON is intentionally lossless. Concurrent editing still uses the room's CRDT.
export async function composition(scope:RequestScope) {
  const {req,services,id,headers}=scope
  const url=new URL('/api/rooms/'+id,req.url)
  const response=await services.rooms.dispatch(id,'read',new Request(url,{headers}))
  if(!response.ok) return response
  const {revision,draft}=await response.json() as Snapshot
  if(draft.kind!=='document'&&draft.kind!=='board') return invalid()
  let value
  try { value=describeNative(draft) }
  catch {return json({error:'unsupported_content'},422)}
  if(req.method==='GET') return json({revision,composition:value})
  const body=await payload(req)
  if(!object(body.composition)||body.composition.kind!==draft.kind||!Number.isSafeInteger(body.revision)) return invalid()
  if(revision!==body.revision) return conflict()
  let next
  try { next=composeNative(body.composition) }
  catch {return invalid()}
  return forward({...scope,req:new Request(url,{method:'PUT'})},'save',new TextEncoder().encode(JSON.stringify({revision,draft:next})))
}
