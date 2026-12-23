import { parseUrl } from './address'
import { forbidden, identifier, invalid, json, object } from './http'
import { remoteMcp, responseBody, sendRequest, type Sender } from './remote'

export type Input=string[]|'string'|'number'|'boolean'|'json'
export type Action = {
  name:string; description:string; url:string; inputs:Record<string,Input>; fields:string[]
  method?:'GET'|'POST'|'PUT'|'PATCH'|'DELETE'|'MCP'; tool?:string
  token?:string; header?:'Authorization'|'X-API-Key'; body?:string
}
export const validField=(name:string)=>/^[a-zA-Z0-9_.-]{1,100}$/.test(name)&&!Object.hasOwn(Object.prototype,name)
export const providerError=()=>json({error:'provider_error'},502)

// A diagnostic service may echo its request headers in a JSON response.
export function providerResult(data:unknown,token?:string) {
  if(token) {
    const raw=JSON.stringify(data)
    if(raw.includes(JSON.stringify(token).slice(1,-1))) return providerError()
  }
  return json(data)
}

// Placeholder values can change the path and query, never the selected HTTPS host.
export function endpoint(value:unknown,origin?:string):value is string {
  if(typeof value!=='string'||value.length>2048) return false
  const authority=/^https:\/\/([a-z0-9.-]+)(?:\/|$)/i.exec(value)?.[1]
  const url=parseUrl(value)
  return !!authority&&!!url&&url.origin!==origin&&!url.hash&&!url.username&&!url.password&&!url.port&&
    url.hostname===authority.toLowerCase()&&/^([\w-]+\.)+[a-z]{2,63}$/.test(url.hostname)&&
    !/\.(local|localhost|internal|test|invalid|onion|lan|home)$/.test(url.hostname)
}

export function validateAction(entry:unknown,origin?:string):entry is Action {
  if(!object(entry)||!identifier(entry.name)||!endpoint(entry.url,origin)||
    typeof entry.description!=='string'||entry.description.length>240||!object(entry.inputs)||
    !Array.isArray(entry.fields)||entry.fields.length>64||entry.fields.some(field=>typeof field!=='string'||!validField(field))||
    (entry.method!==undefined&&!['GET','POST','PUT','PATCH','DELETE','MCP'].includes(String(entry.method)))||
    (entry.header!==undefined&&entry.header!=='Authorization'&&entry.header!=='X-API-Key')||
    (entry.token!==undefined&&(typeof entry.token!=='string'||entry.token.length>8192||/[\r\n]/.test(entry.token)))) return false
  const inputs=entry.inputs
  if(Object.keys(inputs).length>40||Object.entries(inputs).some(([key,v])=>!validField(key)||
    !(Array.isArray(v)?v.length>0&&v.length<=100&&v.every(s=>typeof s==='string'&&s.length<=200):['string','number','boolean','json'].includes(String(v))&&typeof v==='string'))) return false
  if(entry.body!==undefined&&(typeof entry.body!=='string'||!Object.hasOwn(inputs,entry.body))) return false
  const placeholders=Array.from(entry.url.matchAll(/\{([\w.-]+)\}/g),match=>match[1])
  if(placeholders.some(name=>!Object.hasOwn(inputs,name))) return false
  return entry.method!=='MCP'||(typeof entry.tool==='string'&&validField(entry.tool)&&!placeholders.length)
}

export function credentials(action:Pick<Action,'token'|'header'>) {
  const headers=new Headers({Accept:'application/json','User-Agent':'inkFlow/1.0'})
  if(action.token) headers.set(action.header||'Authorization',(action.header==='X-API-Key'?'':'Bearer ')+action.token)
  return headers
}

export function validInput(rule:Input,value:unknown) {
  if(Array.isArray(rule)) return typeof value==='string'&&rule.includes(value)
  return rule==='json'||(typeof value===rule&& (typeof value!=='string'||value.length<=8192))
}
export function createRegistry(entries:Action[],send:Sender=sendRequest) {
  const actions=new Map(entries.map(entry=>[entry.name,entry]))
  return {
    describe:()=>entries.map(({name,description,inputs,method='GET'})=>({name,description,inputs,method})),
    async invoke(name:string,params:unknown):Promise<Response> {
      const action=actions.get(name)
      if(!action||!validateAction(action)) return forbidden()
      const input=params??{}
      if(!object(input)||Object.keys(input).length!==Object.keys(action.inputs).length||
        !Object.entries(action.inputs).every(([k,v])=>Object.hasOwn(input,k)&&validInput(v,input[k]))) return invalid()
      const method=action.method??'GET', headers=credentials(action)
      try {
        let result:unknown
        if(method==='MCP') result=await remoteMcp(action.url,headers,action.tool,input,send)
        else {
          const consumed=new Set<string>()
          const url=action.url.replace(/\{([\w.-]+)\}/g,(_,field)=>{
            consumed.add(field)
            const value=input[field]
            if(typeof value==='object'||value==='.'||value==='..') throw new RangeError('Invalid parameter')
            return encodeURIComponent(String(value))
          })
          const target=new URL(url)
          if(target.origin!==new URL(action.url).origin) return invalid()
          const extra=Object.entries(input).filter(([k])=>!consumed.has(k))
          let body:string|undefined
          if(method==='GET'||method==='DELETE'&&!action.body) {
            for(const [k,v] of extra) target.searchParams.set(k,String(v))
          } else {
            body=JSON.stringify(action.body?input[action.body]:Object.fromEntries(extra))
            headers.set('Content-Type','application/json')
          }
          const response=await send(target.href,{method,headers,redirect:'error',body,signal:AbortSignal.timeout(9000)})
          result=await responseBody(response)
        }
        if(!action.fields.length) return providerResult(result,action.token)
        if(!object(result)||action.fields.some(field=>!Object.hasOwn(result,field))) return providerError()
        return providerResult(Object.fromEntries(action.fields.map(k=>[k,result[k]])),action.token)
      } catch(error) {return error instanceof RangeError?invalid():providerError()}
    },
  }
}
export type Registry=ReturnType<typeof createRegistry>
