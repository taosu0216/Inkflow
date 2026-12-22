import type { Room } from '../sdk/client'
import { RequestError } from '../src/errors'
import type { Role } from '../src/platform'

export type Space={id:string;name:string;role:Role;projects:{id:string;name:string}[]}
export type WorkspaceInfo={user:{id:string;name:string;email?:string;temporary?:boolean};activeProject:string;workspaces:Space[]}
export type RunTask=(task:()=>Promise<void>)=>void
export const roleName={owner:'所有者',edit:'可编辑',comment:'可评论',read:'只读'}

export async function workspaceApi<T=unknown>(path:string,method='GET',data?:unknown,room?:Room):Promise<T>{
  const headers=new Headers()
  if(room?.key) headers.set('Authorization','Bearer '+room.key)
  if(data!==undefined) headers.set('Content-Type','application/json')
  const response=await fetch('/api/'+path,{method,headers,body:JSON.stringify(data),credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(16000)})
  if(!response.ok) {
    const issues:Record<number,string>={400:'请检查名称和内容。',401:'请在空间的连接器中重新授权。',403:'当前账户没有这项权限。',404:'没有找到这项内容。',409:'名称已被占用，或内容有更新。',413:'内容太大。',429:'请求太多，请稍后重试。',502:'外部服务没有返回可用结果。'}
    // The server words its own reasons. Only an answer without one falls back to the status.
    const said=(await response.json().catch(()=>null) as {message?:unknown}|null)?.message
    throw new RequestError(response.status,typeof said==='string'&&said?said:issues[response.status]||'暂时无法连接，请重试。')
  }
  return response.json() as Promise<T>
}
