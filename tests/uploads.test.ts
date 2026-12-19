import { describe, it, expect } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'

const origin=process.env.ROOM_TEST_URL
const creator=process.env.ROOM_CREATE_KEY
function request(path:string,method='GET',credential?:string,body?:unknown) {
  const headers=new Headers()
  if(credential) headers.set('Authorization','Bearer '+credential)
  const binary=body instanceof Uint8Array
  if(body!==undefined) headers.set('Content-Type',binary?'application/zip':'application/json')
  return fetch(new URL(path,origin),{headers,method,body:binary?new Uint8Array(body):JSON.stringify(body),signal:AbortSignal.timeout(25000),redirect:'error'})
}
function source(name:string,extras:Record<string,Uint8Array>={}) {
  return zipSync({
    'dist/index.html':strToU8('<p>'+name+'</p>'),
    'dist/assets/icon.svg':strToU8('<svg/>'),
    'src/app.ts':strToU8('export const privateSource = "private source"'),
    'inkflow.json':strToU8(JSON.stringify({collections:{reviews:'public'}})),
    'server.js':strToU8('export default { async fetch(request,env){ const { change }=await request.json(); const rows=await env.inkflow.data.put("reviews","status",change); return Response.json({change:rows.find(r=>r.mine).value,total:rows.length}) }}'),
    ...extras,
  })
}
async function create(){
  const first=source('first')
  const upload=await request('/api/bundles?title=Brochure','POST',creator,first)
  expect(upload.status).toBe(201)
  const {id,key}=await upload.json() as {id:string;key:string}
  const room='/api/rooms/'+id,reader='/api/p/'+id
  return {first,room,key,reader}
}
async function version(path:string,key?:string) {
  const result=await request(path,'GET',key)
  expect(result.status).toBe(200)
  const project=await result.json() as any
  return JSON.parse((project.draft??project).files['inkflow.bundle.json']).id
}
describe.skipIf(!origin)('whole-project upload',()=>{
  it('keeps the exact original for editors and only releases the chosen frontend to readers',async()=>{
    const {first,room,key,reader}=await create()
    const v1=await version(room,key)
    expect((await request(reader+'/bundle?version='+v1)).status).toBe(404)
    const exported=await request(room+'/bundle?version='+v1+'&source=1','GET',key)
    expect(new Uint8Array(await exported.arrayBuffer())).toEqual(first)
    expect((await request(room+'/publish','POST',key,{revision:1})).ok).toBe(true)
    expect((await request(reader+'/bundle?source=1')).status).toBe(403)
    const publicApp=await request(reader+'/bundle?version='+v1)
    expect(Object.keys(unzipSync(new Uint8Array(await publicApp.arrayBuffer()))).sort()).toEqual(['dist/assets/icon.svg','dist/index.html'])
    const next=room+'/bundle?title=Changed&revision=1'
    const changes=await Promise.all(['v2','different'].map(label=>request(next,'PUT',key,source(label))))
    expect(changes.map(r=>r.status).sort()).toEqual([200,409])
    const v2=await version(room,key)
    expect(v2).not.toBe(v1)
    expect(await version(reader)).toBe(v1)
    expect((await request(reader+'/bundle?version='+v2)).status).toBe(404)
    expect((await request(room+'/publish','POST',key,{revision:2})).ok).toBe(true)
    expect((await request(reader+'/bundle?version='+v1)).status).toBe(404)
    expect((await request(room+'/restore','POST',key,{from:1,revision:2})).status).toBe(200)
    expect(await version(room,key)).toBe(v1)
    expect(await version(reader)).toBe(v2)
    await request(room+'/unpublish','POST',key,{revision:3})
  },100000)
  it('runs the server entry with a viewer-scoped data API and separate draft storage',async()=>{
    const {room,key,reader}=await create()
    const viewer=crypto.randomUUID()
    const run=(route:string,auth?:string,identity=viewer)=>request(route+'/run','POST',auth,{path:'/save',viewer:identity,input:{change:3}})
    const draft=await run(room,key)
    expect(draft.status).toBe(200)
    expect(await draft.json()).toEqual({change:3,total:1})
    expect((await run(reader)).status).toBe(404)
    await request(room+'/publish','POST',key,{revision:1})
    expect(await (await run(reader)).json()).toEqual({change:3,total:1})
    expect(await (await run(reader,undefined,crypto.randomUUID())).json()).toEqual({change:3,total:2})
    expect(await (await run(room,key)).json()).toEqual({change:3,total:1})
    await request(room+'/unpublish','POST',key,{revision:1})
  },90000)
  it('rejects hidden configuration, malformed packages and across-room requests',async()=>{
    const path='/api/bundles?title=Issue'
    expect((await request(path,'POST',creator,source('x',{'src/.env':strToU8('local')}))).status).toBe(400)
    expect((await request(path,'POST',creator,strToU8('broken'))).status).toBe(400)
    expect((await request(path,'POST',undefined,source('x'))).status).toBe(403)
    const {room,key}=await create(), second=await create()
    const v=await version(room,key)
    expect((await request(second.room+'/bundle?version='+v+'&source=1','GET',second.key)).status).toBe(404)
  },70000)
})
