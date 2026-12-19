import { InkflowClient, RequestError } from './client.ts'
import { zipSync, strToU8 } from 'fflate'
import { validateFiles, packageLimits } from '../src/archive.ts'

export { InkflowClient, RequestError }
export * from './archive.ts'
export * from './native.ts'
export { parseProject, validateProject, manifest, type Project } from '../src/domain.ts'

/** Pack only the files explicitly supplied. A client may alternatively upload its own ZIP. */
export function pack(files:Record<string,string|Uint8Array>) {
  const data=Object.fromEntries(Object.entries(files).map(([name,v])=>[name,typeof v==='string'?strToU8(v):new Uint8Array(v)]))
  validateFiles(data)
  const bytes=zipSync(data,{level:6})
  if(bytes.length>packageLimits.compressed) throw new RequestError(413,'ZIP 文件最大 4 MiB。')
  return bytes
}

/** Provision a separate personal workspace for an author running Node. Never log the returned token. */
export async function createWorkspace(origin:string,name='创作者') {
  const host=new InkflowClient(origin).origin
  const session=await fetch(host+'/api/session',{
    method:'POST',body:JSON.stringify({name}),headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',
  })
  if(!session.ok) throw new RequestError(session.status,'无法创建空间。')
  const cookie=session.headers.get('Set-Cookie')?.split(';')[0]
  if(!cookie) throw new RequestError(403,'请在 Node 中运行，网页端可以使用已登录的 InkflowClient。')
  const info=await session.json() as {workspaces:{id:string}[];activeProject:string}
  const workspace=info.workspaces[0].id
  const response=await fetch(host+'/api/workspaces/'+workspace+'/tokens',{
    method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({name}),redirect:'error',
  })
  if(!response.ok) throw new RequestError(response.status,'无法获得工作空间的访问权限。')
  const {token}=await response.json() as {token:string}
  // Only the freshly created account, never an existing Agent token, can issue the browser sign-in.
  const signInUrl=async()=>{
    const transfer=await fetch(host+'/api/session/transfer',{
      method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:'{}',redirect:'error',
    })
    if(!transfer.ok)throw new RequestError(transfer.status,'无法生成账户登录链接。')
    const {code}=await transfer.json() as {code:string}
    return host+'/#transfer='+encodeURIComponent(code)
  }
  return {client:new InkflowClient(host,token),token,workspace,projectId:info.activeProject,signInUrl}
}
