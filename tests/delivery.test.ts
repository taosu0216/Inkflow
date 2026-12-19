import {expect,it} from 'vitest'
import {parseProject} from '../src/domain'
import {createWorkspace,pack} from '../sdk/public'

it('rejects private author files through both text projects and archives',()=>{
  for(const path of ['.env.production','private/.access','tmp/.dev.vars','auth/client.pem','id_rsa','keys/session.pfx','.inkflow-private','node_modules/lib.js']){
    const project={title:'Example',kind:'html',files:{'index.html':'<h1>Hi</h1>',[path]:'local'}}
    expect(parseProject(project),path).toBeNull()
    expect(()=>pack({'dist/index.html':'<h1>Hi</h1>',['src/'+path]:'local'})).toThrow()
  }
  expect(parseProject({title:'Example',kind:'html',files:{'index.html':'<h1>Hi</h1>','src/auth.ts':'export const signIn=()=>{}'}})).not.toBeNull()
})

const origin=process.env.ROOM_TEST_URL
it.skipIf(!origin)('lets an author discover and attach cloud operations without extending them to anonymous readers',async()=>{
  const {client,workspace,token}=await createWorkspace(origin!)
  const room=await client.create({title:'Book',kind:'html',files:{'index.html':'<main>Book</main>','inkflow.json':JSON.stringify({connections:['library.hours']})}})
  const response=await fetch(origin+'/api/connections',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({workspace,action:{name:'library.hours',method:'GET',url:'https://example.org/hours',description:'Hours',inputs:{},fields:['today']}})})
  expect(response.status).toBe(201)
  const {id}=await response.json() as {id:string}
  try {
    const choices=await client.connections()
    expect(choices.connections).toMatchObject([{id,name:'library.hours',method:'GET'}])
    expect(await client.link(room,id)).toMatchObject({name:'library.hours',audience:'team'})
    await expect(client.link(room,id,'public')).rejects.toMatchObject({status:403})
    expect((await client.links(room)).links).toMatchObject([{connection:id,audience:'team'}])
    await client.unlink(room,id)
    expect((await client.links(room)).links).toEqual([])
  } finally {
    await fetch(origin+'/api/connections/'+id,{method:'DELETE',headers:{Authorization:'Bearer '+token}})
  }
},90000)
