import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import service from '../server.js'
const id='RL-ABCD2345'
const booking={id,ids:['brakes','chain'],bike:'公路车',note:'后刹偏软'}
const visitor={member:false,role:'visitor'}, editor={member:true,role:'edit'}
function shop(){
  const books=new Map()
  const visits=new Map()
  return async function call(action,input={},actor=visitor,device=1){
    if(!visits.has(device))visits.set(device,new Map())
    const get=c=> c==='tickets'?books:visits.get(device)
    const data={
      async list(c){return structuredClone([...get(c).values()])},
      async put(c,key,value,revision){
        const rows=get(c),version=rows.get(key)?.version||0
        if(revision!==undefined && revision!==version)throw Error('conflict')
        rows.set(key,{key,value:structuredClone(value),version:version+1})
        return this.list(c)
      }
    }
    const r=await service.fetch({url:'/'+action,json:async()=>input},{inkflow:{actor:async()=>actor,data}})
    return {code:r.status,...await r.json()}
  }
}
test('工单仅供服务端访问，顾客查看记录只归本机',()=>{
  const {collections}=JSON.parse(readFileSync(new URL('../inkflow.json',import.meta.url)))
  assert.equal(collections.tickets,'server')
  assert.equal(collections.views,'private')
})
test('未登录、只读、评论和非成员无权查看列表或更新，同一工单保持原进度',async()=>{
  const call=shop()
  const {ticket}=await call('create',booking)
  for(const actor of [visitor,{member:true,role:'read'},{member:true,role:'comment'},{member:false,role:'edit'},null]){
    for(const action of ['workshop','advance']){
      const r=await call(action,{id,version:ticket.version,member:true,role:'owner'},actor)
      assert.equal(r.code,403)
      assert.deepEqual(Object.keys(r),['code','error'])
    }
  }
  assert.equal((await call('lookup',{id})).ticket.stage,0)
})
test('报价和开单一致，陌生设备凭号查单，店员更改进度，旧窗口不会多改一步',async()=>{
  const call=shop()
  const quote=await call('quote',booking)
  assert.equal(quote.total,84)
  assert.equal(quote.minutes,35)
  const {ticket}=await call('create',{...booking,total:1,stage:2})
  assert.equal(ticket.total,quote.total)
  assert.equal(ticket.stage,0)
  const empty=await call('start',{},visitor,2)
  assert.equal(empty.ticket,null)
  assert.deepEqual(empty.recent,[])
  assert.match((await call('lookup',{id:'RL-ABCDEFGH'},visitor,2)).error,/没找到/)
  const rows=(await call('workshop',{},editor)).tickets
  assert.equal(rows.length,1)
  const payload={id,version:rows[0].version}
  assert.equal((await call('advance',payload,editor)).ticket.stage,1)
  assert.match((await call('advance',payload,editor)).error,/刷新/)
  const found=await call('lookup',{id},visitor,2)
  assert.equal(found.ticket.stage,1)
  assert.equal(found.tickets,undefined)
  assert.equal((await call('advance',{id,version:found.ticket.version},{member:true,role:'owner'})).ticket.stage,2)
  assert.equal((await call('start',{},visitor,2)).ticket.stage,2)
})
test('不保存联系方式，车况只能填写演示内容',async()=>{
  const call=shop()
  for(const note of ['联系我','使用演示@地址','00000000000']){
    assert.match((await call('create',{...booking,note})).error,/个人信息/)
  }
  assert.equal((await call('workshop',{},editor)).tickets.length,0)
})
