import { endpoint } from './connectors'
import { digest, label, object } from './http'
import { responseBody, type Sender } from './remote'

export type Provider={
  id:string; label:string; origin:string; authorizationUrl:string; tokenUrl:string; revokeUrl?:string
  issuer?:string; resource:string; resourceIndicator?:boolean; scopes:string[]
  clientId:string; clientSecret?:string; auth?:'client_secret_basic'|'client_secret_post'|'none'
  /** For a service found from its address: the callback this client was registered with, the name the
   * authorization server knows the resource by, and leniency about what real servers send back. */
  redirect?:string; indicator?:string; discovered?:boolean
}
export type Tokens={access:string;refresh?:string}

function configured(p:unknown,origin:string):p is Provider {
  if(!object(p)||typeof p.id!=='string'||!/^[a-z][a-z0-9-]{0,39}$/.test(p.id)||!label(p.label)||
    p.origin!==origin||!label(p.clientId,1024)||!endpoint(p.resource,origin)||new URL(p.resource).search||
    !endpoint(p.authorizationUrl,origin)||!endpoint(p.tokenUrl,origin)||
    p.revokeUrl!==undefined&&!endpoint(p.revokeUrl,origin)||
    p.issuer!==undefined&&!endpoint(p.issuer,origin)||
    p.resourceIndicator!==undefined&&typeof p.resourceIndicator!=='boolean'||
    !Array.isArray(p.scopes)||p.scopes.length>64||
    p.scopes.some(v=>typeof v!=='string'||!(/^[\x21\x23-\x5B\x5D-\x7E]{1,256}$/.test(v)))) return false
  const query=new URL(p.authorizationUrl).searchParams
  // A deployment may request consent or offline access, never place credentials in the browser.
  if(['client_secret','client_assertion','code_verifier','access_token','refresh_token'].some(key=>query.has(key))) return false
  if(p.clientSecret===undefined) return p.auth===undefined||p.auth==='none'
  return !!label(p.clientSecret,8192)&&(p.auth===undefined||p.auth==='client_secret_basic'||p.auth==='client_secret_post')
}

export function providers(config:string|undefined,origin:string) {
  if(!config) return []
  try {
    const entries:unknown=JSON.parse(config)
    if(!Array.isArray(entries)||!entries.every(p=>configured(p,origin))||
      new Set(entries.map(p=>p.id)).size!==entries.length) return []
    return entries
  } catch {return []}
}

// Secret rotation preserves grants. Changes to the issuer, client, scopes or targets require new consent.
export function binding(p:Provider) {
  return digest(JSON.stringify([p.id,p.origin,p.issuer,p.authorizationUrl,p.tokenUrl,p.revokeUrl,
    p.clientId,p.resource,p.resourceIndicator,[...p.scopes].sort(),
    // Only a discovered service has these. Leaving them out keeps the digest of every grant made before.
    ...p.redirect?[p.redirect,p.indicator]:[]]))
}

export function permits(p:Provider,url:string) {
  const base=new URL(p.resource),target=new URL(url)
  return target.origin===base.origin && (base.pathname.endsWith('/')?
    target.pathname.startsWith(base.pathname):target.pathname===base.pathname)
}

export const redirectUri=(p:Provider)=>p.redirect??p.origin+'/api/connections/oauth/'+p.id+'/callback'
export async function authorizationUrl(p:Provider,state:string,verifier:string) {
  const url=new URL(p.authorizationUrl)
  const challenge=(await digest(verifier)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
  for(const [key,value] of Object.entries({
    client_id:p.clientId,response_type:'code',redirect_uri:redirectUri(p),state,
    code_challenge:challenge,code_challenge_method:'S256',
  })) url.searchParams.set(key,value)
  if(p.scopes.length) url.searchParams.set('scope',p.scopes.join(' '))
  if(p.resourceIndicator) url.searchParams.set('resource',p.indicator??p.resource)
  return url.href
}

const formEncode=(value:string)=>new URLSearchParams({v:value}).toString().slice(2)
function post(send:Sender,p:Provider,url:string,values:Record<string,string>) {
  const body=new URLSearchParams(values)
  const headers=new Headers({'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'})
  if(p.clientSecret&&p.auth!=='client_secret_post') {
    headers.set('Authorization','Basic '+btoa(formEncode(p.clientId)+':'+formEncode(p.clientSecret)))
  } else {
    body.set('client_id',p.clientId)
    if(p.clientSecret) body.set('client_secret',p.clientSecret)
  }
  return send(url,{method:'POST',body:body.toString(),headers,redirect:'error',signal:AbortSignal.timeout(7500)})
}

/** The server no longer knows this client, so the next sign-in has to register again. */
export class ClientRejected extends Error {}

export async function exchange(send:Sender,p:Provider,grant:{code:string;verifier:string}|{refresh:string}) {
  const form:Record<string,string>='code' in grant?
    {grant_type:'authorization_code',code:grant.code,code_verifier:grant.verifier,redirect_uri:redirectUri(p)}:
    {grant_type:'refresh_token',refresh_token:grant.refresh}
  if(p.resourceIndicator) form.resource=p.indicator??p.resource
  const result=await post(send,p,p.tokenUrl,form)
  if(result.status===400||result.status===401) {
    const failure=await responseBody(new Response(result.body))
    if(failure?.error==='invalid_client') throw new ClientRejected()
    if(result.status===400&&failure?.error==='invalid_grant') return null
    throw Error('Provider rejected exchange')
  }
  const data:unknown=await responseBody(result)
  // RFC 6750 allows fewer characters, yet hosted MCP servers put colons in theirs. Neither form can break a header.
  const token=p.discovered?/^[\x21-\x7e]{1,8192}$/:/^[a-zA-Z0-9._~+/-]{1,8192}=*$/
  if(!object(data)||typeof data.access_token!=='string'||!token.test(data.access_token)||
    typeof data.token_type!=='string'||data.token_type.toLowerCase()!=='bearer'||
    data.refresh_token!==undefined&&!label(data.refresh_token,8192)||
    // A discovered service says itself which scopes to ask for, and a person may grant fewer of them.
    !p.discovered&&data.scope!==undefined&&(typeof data.scope!=='string'||!p.scopes.every(s=>String(data.scope).split(' ').includes(s)))) {
    throw Error('Invalid token response')
  }
  const lifetime=data.expires_in===undefined?null:Number(data.expires_in)
  if(lifetime!==null&&(!Number.isSafeInteger(lifetime)||lifetime<=0||lifetime>Number.MAX_SAFE_INTEGER/1000)) throw Error('Invalid token duration')
  // Keep the original refresh token when the service doesn't issue a replacement.
  const refresh=data.refresh_token as string|undefined ?? ('refresh' in grant?grant.refresh:undefined)
  const tokens:Tokens={access:data.access_token,refresh}
  return {tokens,expires:lifetime===null?null:Math.floor(Date.now()/1000)+lifetime-Math.min(30,Math.floor(lifetime/10)),answer:data}
}

export async function revoke(send:Sender,p:Provider,tokens:Tokens) {
  const url=p.revokeUrl
  if(!url) return false
  const results=await Promise.all([tokens.refresh,tokens.access].map(async(token,index)=>{
    if(!token) return true
    try {
      const response=await post(send,p,url,{token,token_type_hint:index===0?'refresh_token':'access_token'})
      void response.body?.cancel().catch(()=>{})
      return response.ok
    } catch {return false}
  }))
  return results.every(Boolean)
}
