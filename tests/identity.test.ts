import { describe,it,expect } from 'vitest'
import { account } from '../src/account'
import { identify } from '../src/identity'
import { memoryDatabase } from './memory-db'

function setup() {
  const db=memoryDatabase()
  const call=async(path:string,method='GET',auth='',data?:unknown)=>{
    const headers=new Headers({'Content-Type':'application/json'})
    if(auth.startsWith('ink_')&&!auth.includes('=')) headers.set('Authorization','Bearer '+auth)
    else if(auth) headers.set('Cookie',auth)
    const request=new Request('https://example.org/api/'+path,{method,headers,body:JSON.stringify(data)})
    return account(request,{db,user:await identify(db,request),disconnect:async()=>{}})
  }
  const session=async(name:string)=>{
    const response=await call('session','POST','',{name})
    const cookie=response.headers.get('Set-Cookie')!.split(';')[0]
    const info=await response.json() as any
    return {cookie,id:info.user.id,space:'workspaces/'+info.workspaces[0].id,project:info.activeProject}
  }
  return {call,session,db}
}

describe('workspace access',()=>{
  it('restricts agent tokens to one team and supports immediate withdrawal',async()=>{
    const {call,session,db}=setup()
    const owner=await session('owner')
    await call('workspaces','POST',owner.cookie,{name:'second'})
    const {token,id}=await (await call(owner.space+'/tokens','POST',owner.cookie,{name:'worker'})).json() as any
    expect(await db.one('SELECT id FROM passes WHERE digest=?',token)).toBeNull()
    expect((await (await call('session','GET',token)).json() as any).workspaces).toHaveLength(1)
    expect((await call(owner.space+'/tokens','POST',token,{})).status).toBe(403)
    expect((await call(owner.space+'/tokens/'+id,'DELETE',owner.cookie)).ok).toBe(true)
    expect((await call('session','GET',token)).status).toBe(403)
  })
  it('redeems invitations once, enforces roles and stops project access after removal',async()=>{
    const {call,session}=setup()
    const owner=await session('owner'),guest=await session('editor')
    const {code}=await (await call(owner.space+'/invitations','POST',owner.cookie,{role:'read'})).json() as any
    expect((await call('session/join','POST',guest.cookie,{code})).ok).toBe(true)
    expect((await call('session/join','POST',guest.cookie,{code})).status).toBe(403)
    expect((await call('projects/'+owner.project,'PATCH',guest.cookie,{name:'bad'})).status).toBe(403)
    const member=owner.space+'/members/'+guest.id
    expect((await call(member,'PATCH',owner.cookie,{role:'edit'})).ok).toBe(true)
    expect((await call('projects/'+owner.project,'PATCH',guest.cookie,{name:'ok'})).ok).toBe(true)
    expect((await call(member,'DELETE',owner.cookie)).ok).toBe(true)
    expect((await call('projects/'+owner.project,'PATCH',guest.cookie,{name:'bad'})).status).toBe(403)
  })
  it('only consumes a sign-in link once',async()=>{
    const {call,session}=setup()
    const owner=await session('owner')
    const {code}=await (await call('session/transfer','POST',owner.cookie,{})).json() as any
    const identity=await call('session/transfer','POST','',{code})
    expect(identity.headers.get('Set-Cookie')).toContain('HttpOnly')
    expect((await call('session/transfer','POST','',{code})).status).toBe(403)
  })
})
