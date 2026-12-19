import { describe, it, expect, vi } from 'vitest'
import { createBridge } from '../web/preview/bridge'
import { createWorkspace, pack, uploadBundle, downloadBundle, versionOf } from '../sdk/public'

const manifest = {
  collections:{ stock:'server', notices:'shared', requests:'private' },
  connections:[], serverConnections:['notify'],
} as const

it('keeps server data off the preview port and notifies listeners only on committed batches',async()=>{
  const changed = vi.fn()
  const preview=createBridge({...manifest,connections:[],serverConnections:['notify']},undefined,changed)
  const run=(method:string,...args:unknown[])=>preview.run(method,args)
  expect(await run('actor')).toMatchObject({member:false,mode:'preview'})
  await expect(run('list','stock')).rejects.toMatchObject({code:'forbidden'})
  await expect(run('call','notify',{})).rejects.toMatchObject({code:'forbidden'})
  await run('subscribe','notices')
  const set={op:'put',collection:'notices',key:'number',value:2,ifVersion:0}
  await expect(run('batch',[set,{...set,collection:'stock'}])).rejects.toMatchObject({code:'forbidden'})
  await expect(run('batch',[set,set])).rejects.toMatchObject({code:'conflict'})
  expect(changed).not.toHaveBeenCalled()
  expect(await run('list','notices')).toEqual([])
  const result=await run('batch',[set,{...set,key:'other'},{...set,collection:'requests'}])
  expect(result).toMatchObject([{value:2},{key:'other'},{key:'number'}])
  expect(changed).toHaveBeenCalledTimes(1)
  preview.close()
})

const host=process.env.ROOM_TEST_URL
const app=`export default {async fetch(req,{inkflow}){
  const actor=await inkflow.actor()
  const {mode}=await req.json()
  const data=inkflow.data
  if(mode==='me')return Response.json(actor)
  if(mode==='list')return Response.json((await data.list('stock')).map(r=>r.key))
  if(!actor.member||!['owner','edit'].includes(actor.role))return Response.json({error:'forbidden'},{status:403})
  const set={op:'put',collection:'stock',key:'seat',value:{ready:true},ifVersion:0}
  const result=await data.batch([set,mode==='fail'?set:{...set,collection:'notices'}])
  return Response.json(result)
}}`

describe.skipIf(!host)('server permissions and atomic records',()=>{
  it('uses the verified role, commits all changes together and isolates privileged state from the browser',async()=>{
    const {client,token,projectId}=await createWorkspace(host!)
    const zip=pack({'dist/index.html':'<p>Seat</p>','server.js':app,'inkflow.json':JSON.stringify(manifest)})
    const {id}=await uploadBundle(client,zip,{title:'Seats',project:projectId})
    const room={id,key:''}
    const saved=await client.read(room)
    expect(await downloadBundle(client,versionOf(saved.draft),{room,source:true})).toEqual(zip)
    const viewer=crypto.randomUUID()
    function post(route:string,payload:object,member=false,extra:Record<string,string>={}) {
      const headers=new Headers({'Content-Type':'application/json',...extra})
      if(member)headers.set('Authorization','Bearer '+token)
      return fetch(host+'/api/p/'+id+'/'+route,{headers,method:'POST',body:JSON.stringify({viewer,...payload})})
    }
    const call=(mode:string,member=false)=>post('run',{path:'/seat',input:{mode}},member)
    expect((await call('me')).status).toBe(404)
    await client.publish(room,1)
    try {
      const user=await (await call('me',true)).json() as {id:string}
      const guest=await (await call('me')).json() as {id:string}
      expect(user).toMatchObject({role:'owner',member:true,mode:'published'})
      expect(guest).toMatchObject({role:'visitor',member:false})
      expect(user.id).not.toEqual(guest.id)
      expect(await (await post('actor',{viewer:crypto.randomUUID()},true)).json()).toEqual(user)
      expect(await (await post('actor',{})).json()).toEqual(guest)
      expect((await call('book')).status).toBe(403)
      expect((await call('fail',true)).status).toBe(409)
      expect(await (await call('list')).json()).toEqual([])
      const results=await Promise.all([call('book',true),call('book',true)])
      expect(results.map(r=>r.status).sort()).toEqual([200,409])
      expect(await (await call('list')).json()).toEqual(['seat'])
      const read={command:{op:'list',collection:'stock'}}
      expect((await post('data',read,true,{'x-inkflow-server':'1'})).status).toBe(403)
      const write={op:'put',collection:'notices',key:'other',value:42}
      const failure={op:'batch',commands:[write,{...write,collection:'stock'}]}
      expect((await post('data',{command:failure})).status).toBe(403)
      const notices=await (await post('data',{command:{op:'list',collection:'notices'}})).json()
      expect(notices).toMatchObject([{key:'seat',value:{ready:true}}])
    } finally {await client.unpublish(room,1)}
  },120000)
})
