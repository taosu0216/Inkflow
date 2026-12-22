import { providerError } from './connectors'
import { conflict, digest, forbidden, json, missing, randomCode, unavailable } from './http'
import type { Identity } from './identity'
import { authorizationUrl, binding, ClientRejected, exchange, permits, providers, redirectUri, revoke, type Provider, type Tokens } from './oauth-provider'
import type { Database } from './platform'
import { sendRequest, type Sender } from './remote'
import { vault } from './vault'

type Grant={
  id:string; owner:string; provider:string; binding:string; credentials:string; renewable:number; expires:number|null
}
type Pending={verifier:string;binding:string}
/** `found` supplies the providers discovered from a service's address, next to the registered ones. */
type Context={db:Database;cipher:string;config?:string;origin:string;send?:Sender;found?:(id:string)=>Promise<Provider|undefined>}
const expired=(g:Grant)=>g.expires!==null&&g.expires<=Math.floor(Date.now()/1000)
export const renew=()=>json({error:'oauth_required'},401)

/** The page an approval returns to. It tells the page that opened it, and closes itself. */
export function finish(status:number,message:string,channel='inkflow:oauth') {
  const nonce=randomCode()
  // Do not include query parameters, tokens or third-party descriptions in the return page.
  return new Response('<!doctype html><html lang="zh"><meta charset="UTF-8">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>连接授权</title>'+
    '<script nonce="'+nonce+'">history.replaceState(null,"",location.pathname);'+
    'if(window.BroadcastChannel){const c=new BroadcastChannel("'+channel+'");'+
    'c.postMessage('+String(status===200)+');c.close()}'+(status===200&&channel!=='inkflow:oauth'?'window.close();':'')+
    '</script><h2>'+message+'</h2><p>请关闭此页，返回作品查看连接状态。</p></html>',{status,headers:{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, no-transform','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-"+nonce+"'",
      'X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff',
    }})
}

export function oauth({db,cipher,config,origin,send=sendRequest,found}:Context) {
  const available=providers(config,origin)
  const lookup=(id:string)=>available.find(item=>item.id===id)
  const resolve=async(id:string)=>lookup(id)??await found?.(id)
  const find=(owner:string,id:string)=>db.one<Grant>('SELECT * FROM oauth_grants WHERE owner=? AND provider=?',owner,id)
  async function list(owner:string) {
    const grants=await db.all<Grant&{actions:number}>(
      'SELECT g.*, (SELECT COUNT(*) FROM connections WHERE oauth=g.id) AS actions FROM oauth_grants g WHERE owner=?',owner)
    const options=await Promise.all(available.map(async p=>{
      const grant=grants.find(g=>g.provider===p.id)
      const {id,label,scopes,resource}=p
      return {id,label,resource,scopes,connected:!!grant,actions:grant?.actions??0,
        expired:!!grant&&(grant.binding!==await binding(p)||(!grant.renewable&&expired(grant)))}
    }))
    // A removed service must still have a way for its owner to revoke all local uses.
    // Grants of discovered services are listed with those services, not as registered providers.
    const old=grants.filter(g=>!lookup(g.provider)&&!g.provider.startsWith('s-')).map(g=>({
      id:g.provider,label:g.provider,connected:true,expired:true,actions:g.actions,unavailable:true,
    }))
    return [...options,...old]
  }

  async function start(user:Identity,p:Provider) {
    if(await find(user.id,p.id)) return conflict()
    const state=randomCode(),key=await digest(state),verifier=randomCode()
    const payload=await (await vault(cipher)).lock(key,{verifier,binding:await binding(p)})
    await db.batch([
      ['DELETE FROM oauth_pending WHERE expires<=unixepoch()'],
      ['INSERT OR REPLACE INTO oauth_pending(digest,session,provider,origin,payload,expires) VALUES(?,?,?,?,?,unixepoch()+600)',
        key,user.pass,p.id,p.origin,payload],
    ])
    return json({url:await authorizationUrl(p,state,verifier)})
  }

  async function complete(req:Request,user:Identity,p:Provider) {
    const url=new URL(req.url),params=url.searchParams,state=params.get('state')
    const denied=()=>finish(403,'授权已失效，请用发起授权的浏览器重试。')
    if(!state||!/^[a-zA-Z0-9_-]{43}$/.test(state)||params.getAll('state').length!==1||
      url.origin+url.pathname!==redirectUri(p)||
      req.headers.has('Sec-Fetch-Dest')&&req.headers.get('Sec-Fetch-Dest')!=='document') return denied()
    const key=await digest(state)
    // Consume before contacting the provider, so duplicate callbacks can never redeem a code twice.
    const pending=await db.one<{payload:string}>(
      'DELETE FROM oauth_pending WHERE digest=? AND session=? AND provider=? AND origin=? AND expires>unixepoch() RETURNING payload',
      key,user.pass,p.id,url.origin)
    if(!pending||params.getAll('iss').length>1||params.has('iss')&&params.get('iss')!==p.issuer) return denied()
    if(params.has('error')) return finish(400,'服务未授权，连接未保存。')
    const code=params.get('code')
    if(!code||code.length>8192||params.getAll('code').length!==1) return denied()
    try {
      const box=await vault(cipher),proof=await box.open<Pending>(key,pending.payload)
      if(proof.binding!==await binding(p)) return denied()
      if(await find(user.id,p.id)) return finish(409,'这项服务已有授权。')
      const result=await exchange(send,p,{code,verifier:proof.verifier})
      if(!result) return denied()
      const id=crypto.randomUUID(),credentials=await box.lock(id,result.tokens)
      const inserted=await db.run(
        'INSERT OR IGNORE INTO oauth_grants(id,owner,provider,binding,credentials,expires,renewable) VALUES(?,?,?,?,?,?,?)',
        id,user.id,p.id,proof.binding,credentials,result.expires,result.tokens.refresh?1:0)
      return inserted?finish(200,'授权成功'):finish(409,'这项服务已有授权。')
    } catch {return finish(502,'服务未能完成授权，请稍后重试。')}
  }

  async function remove(user:Identity,id:string) {
    // Local calls stop even if the provider is offline. The UI reports upstream revocation separately.
    const grant=await db.one<Grant>('DELETE FROM oauth_grants WHERE owner=? AND provider=? RETURNING *',user.id,id)
    if(!grant) return missing()
    const p=await resolve(id)
    let remote=false
    if(p&&grant.binding===await binding(p)) {
      try {remote=await revoke(send,p,await (await vault(cipher)).open<Tokens>(grant.id,grant.credentials))}
      catch { /* The local grant has been removed. */ }
    }
    return json({revoked:true,remote})
  }

  async function route(req:Request,user:Identity) {
    if(user.scope||user.preview) return forbidden()
    const {method}=req
    const [, , , ,id,op]=new URL(req.url).pathname.split('/')
    if(!id&&method==='GET') return json({providers:await list(user.id)})
    if(!op&&method==='DELETE'&&id) return remove(user,id)
    const p=lookup(id)
    if(!p) return missing()
    if(op==='callback'&&method==='GET') return complete(req,user,p)
    if(!op&&method==='POST') return start(user,p)
    return missing()
  }

  // Only the account holder can attach a grant. Teammates and agents may invoke an existing action.
  async function select(user:Identity,id:unknown,url:string) {
    if(user.scope||user.preview||typeof id!=='string') return null
    const p=lookup(id)
    if(!p||!permits(p,url)) return null
    const grant=await find(user.id,p.id)
    return grant&&grant.binding===await binding(p)&&(grant.renewable||!expired(grant))?grant.id:null
  }

  async function access(owner:string,id:string,url:string,workspace?:string|null) {
    const box=await vault(cipher)
    // A conditional lease serializes refresh-token rotation across Worker instances.
    for(const delay of [0,40,120,300,700,1500,2500,2500]) {
      if(delay) await new Promise(resolve=>setTimeout(resolve,delay))
      const grant=await db.one<Grant>('SELECT * FROM oauth_grants WHERE id=? AND owner=? AND '+
        '(? IS NULL OR EXISTS(SELECT 1 FROM members WHERE workspace=? AND person=owner))',id,owner,workspace??null,workspace??null)
      if(!grant) return forbidden()
      const p=await resolve(grant.provider)
      if(!p||grant.binding!==await binding(p)||!permits(p,url)) return renew()
      let {credentials}=grant
      let tokens=await box.open<Tokens>(id,credentials)
      if(expired(grant)) {
        if(!grant.renewable||!tokens.refresh) return renew()
        const lease=await db.run('UPDATE oauth_grants SET refreshing=unixepoch()+15 WHERE id=? AND credentials=? AND refreshing<=unixepoch()',id,credentials)
        if(!lease) continue
        try {
          const next=await exchange(send,p,{refresh:tokens.refresh}).catch(error=>{
            if(error instanceof ClientRejected) return null
            throw error
          })
          if(!next) {
            await db.run('UPDATE oauth_grants SET renewable=0, expires=0, refreshing=0 WHERE id=? AND credentials=?',id,credentials)
            return renew()
          }
          const encrypted=await box.lock(id,next.tokens)
          const saved=await db.run('UPDATE oauth_grants SET credentials=?, expires=?, refreshing=0 WHERE id=? AND credentials=?',
            encrypted,next.expires,id,credentials)
          if(!saved) return forbidden()
          credentials=encrypted
          tokens=next.tokens
        } catch {
          await db.run('UPDATE oauth_grants SET refreshing=0 WHERE id=? AND credentials=?',id,credentials)
          return providerError()
        }
      }
      let rejected=false
      const forward:Sender=async(target,options)=>{
        if(!permits(p,target)) throw Error('Unapproved service')
        const response=await send(target,options)
        // Do not replay a business write. A later, explicit call can refresh if the service allows it.
        if(response.status===401) {
          rejected=true
          await db.run('UPDATE oauth_grants SET expires=0 WHERE id=? AND credentials=?',id,credentials)
        }
        return response
      }
      return {token:tokens.access,send:forward,rejected:()=>rejected}
    }
    return unavailable()
  }
  return {route,list,select,access,remove}
}
