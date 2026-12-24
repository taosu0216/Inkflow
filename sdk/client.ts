import { parseUrl } from '../src/address.ts'
import { RequestError } from '../src/errors.ts'
import { pictureType } from '../src/picture.ts'
import { filePattern } from '../src/review.ts'
export { RequestError }
import type { Project, Snapshot, Room } from '../src/domain.ts'
import type { NativeEdit } from '../src/native.ts'
import type { RoomComment, HistoryEntry } from '../src/room/types.ts'
import type { Feedback, FeedbackEntry, FeedbackKind, FeedbackRound } from '../src/feedback.ts'
import type { RoomSummary, Access } from '../src/platform.ts'
export type { Room }
export type ConnectionInfo={
  id:string;name:string;method:string;description:string;workspace:string|null
  owned:boolean;inputs:Record<string,string[]|string>;fields:string[]
  /** Set for operations of a connected account: the service, the inputs that may be left out, and whether it only queries. */
  from?:string;optional?:string[];reads?:boolean
}
export type Audience='team'|'personal'|'public'
export type Discovery = {
  version: 1
  /** The command line tool released with this site. */
  cliVersion: string
  limits: Record<string, unknown>
  connections: Array<{ name:string; description:string; inputs: Record<string,string[]|string> }>
  guide:string
  module:string
  declarations:string
  schema:string
  mcp:string|null
  server:boolean
  bundles:{files:number;bytes:number;compressed:number}|null
}

function apiError(status:number,creating:boolean) {
  const denied=status===401 || status===403
  const message = denied && creating ? '无法保存到这个项目。请切换项目或检查创建权限。'
    : denied ? '协作链接无效，请向作者索取完整的邀请链接。'
    : status===404 ? '找不到作品。请检查链接，或确认作者已经发布。'
    : status===409 ? '其他人保存了新版本。请保留本地更改并读取最新草稿。'
    : status===422 ? '作品包含此接口无法保留的内容。请打开原作品编辑，或用原始项目文件保存。'
    : status===400 || status===413 ? '请检查入口、权限声明和文件大小。作品最多 32 个文件，合计 96 KiB。'
    : '请求失败，请稍后重试。'
  return new RequestError(status,message)
}

/** A call to an outside service has nothing to do with a work, so it needs words of its own. */
const callProblem=(status:number)=>new RequestError(status,
  status===400 ? '填的输入和这个操作要求的不一致。请重新查一遍能用的操作，照它的 inputs 填写。'
    : status===401 ? '这个账号需要重新授权。请用户在「连接器」里处理。'
    : status===403 || status===404 ? '没有这个操作，或者账号的主人没有把它勾给 AI 助手。请重新查一遍能用的操作。'
    : status===429 ? '请求太多，请稍后重试。'
    : '外部服务没有返回可用的结果。重试一次还是这样时，请用户在「连接器」里检查这个服务。')

function assetPath(src:string) {
  const [,hash,type]=filePattern.exec(src)??[]
  if(!hash) throw new RequestError(400,'文件地址无效。')
  return hash+'-'+type
}

function validId(id:string) {
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]+$/.test(id)) throw new RequestError(400,'作品编号无效。')
  return id
}

/** Publishing never saves local changes. An explicit room grant takes priority over workspace access. */
export class InkflowClient {
  readonly origin:string
  readonly #workspace?:string
  readonly #agent?:string
  readonly #again:number
  /** People who have a work open see `agent` beside each change. It grants nothing. Reading is tried `again` this many times when no answer comes. */
  constructor(origin:string,workspaceToken?:string,agent?:string,again=0) {
    const url=parseUrl(origin)
    const loopback=url && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    if(!url || url.pathname!=='/' || url.search || url.hash || url.username || url.password ||
      !(url.protocol==='https:' || (loopback && url.protocol==='http:'))) {
      throw new RequestError(400,'请提供 HTTPS 服务地址。本机调试可用 http://localhost 或 http://127.0.0.1。')
    }
    this.origin=url.origin
    if(workspaceToken&&!/^ink_[\w-]{43}$/.test(workspaceToken)) throw new RequestError(400,'请使用空间内生成的 Agent 凭证。')
    this.#workspace=workspaceToken
    this.#agent=agent
    this.#again=again
  }

  /** Only a request that changes nothing may simply be sent once more. */
  async #reach(send:()=>Promise<Response>,reading:boolean) {
    for(let tries=0;;tries++) {
      const last=!reading||tries>=this.#again
      try {
        const response=await send()
        if(last||response.status<502||response.status>504) return response
      } catch(error) { if(last) throw error }
      await new Promise(done=>setTimeout(done,1000*3**tries))
    }
  }

  private async request<T>(path:string, key?:string, method='GET', data?:unknown):Promise<T> {
    const headers = new Headers()
    const token=key||(!path.startsWith('/api/p/')&&path!=='/api/sdk'?this.#workspace:undefined)
    if(token) headers.set('Authorization','Bearer '+token)
    if(token&&this.#agent) headers.set('X-Inkflow-Agent',encodeURIComponent(this.#agent))
    if(data) headers.set('Content-Type','application/json')
    const response=await this.#reach(()=>fetch(this.origin+path, {
      headers,method,body:JSON.stringify(data),cache:'no-store',credentials:'same-origin',
      redirect:'error',signal:AbortSignal.timeout(15000),
    }),method==='GET')
    if(!response.ok) {
      const detail=await response.json().catch(()=>({})) as {message?:string;error?:string}
      if(([400,410,413].includes(response.status)||detail.error==='needs_person')&&typeof detail.message==='string') throw new RequestError(response.status,detail.message)
      if((path.endsWith('/composition')||path.startsWith('/api/compose'))&&[400,413].includes(response.status)){
        throw new RequestError(response.status,response.status===413?'内容超出容量。请拆分改动或缩小文档。'
          :'请检查文档段落、白板图形与引用，或重新读取作品后核对修改位置。')
      }
      if(path.endsWith('/invoke')) throw callProblem(response.status)
      if(method==='GET'&&/^\/api\/rooms(?:\?|$)/.test(path)&&[401,403].includes(response.status)) throw new RequestError(response.status,'登录已失效，或没有权限查看这个空间。请重新登录。')
      throw apiError(response.status,path.split('?')[0]==='/api/rooms')
    }
    return response.json() as Promise<T>
  }

  discover(){return this.request<Discovery>('/api/sdk')}
  connections(workspace?:string){
    return this.request<{connections:ConnectionInfo[]}>('/api/connections'+(workspace?'?workspace='+validId(workspace):''))
  }
  invoke(connection:string,input:unknown){
    return this.request<unknown>('/api/connections/'+validId(connection)+'/invoke',undefined,'POST',{input})
  }
  links(room:Room){
    return this.request<{links:{connection:string;name:string;audience:Audience}[]}>('/api/rooms/'+validId(room.id)+'/links',room.key)
  }
  /** Workspace tokens may link team operations. A public grant requires its owner's browser session. */
  link(room:Room,connection:string,audience:Audience='team'){
    return this.request<{name:string;audience:Audience}>('/api/rooms/'+validId(room.id)+'/links',room.key,'POST',
      {connection:validId(connection),audience})
  }
  unlink(room:Room,connection:string){
    return this.request<{revoked:boolean}>('/api/rooms/'+validId(room.id)+'/links/'+validId(connection),room.key,'DELETE')
  }
  /** Binary transport for uploadBundle and downloadBundle. A public download never sends credentials. */
  async transferBundle(path:string,key?:string,data?:Uint8Array) {
    const url=new URL(path,this.origin)
    if(url.origin!==this.origin||!/^\/api\/(?:bundles|(?:p|rooms)\/[\w-]+\/bundle)$/.test(url.pathname))
      throw new RequestError(400,'请检查作品包地址。')
    const published=url.pathname.startsWith('/api/p/')
    const headers=new Headers()
    const grant=key||this.#workspace
    if(!published&&grant) headers.set('Authorization','Bearer '+grant)
    if(data) headers.set('Content-Type','application/zip')
    return this.#reach(()=>fetch(url.href,{
      method:data?(url.pathname==='/api/bundles'?'POST':'PUT'):'GET', headers,
      redirect:'error',cache:'no-store',credentials:published?'omit':'same-origin',
      signal:AbortSignal.timeout(45000),body:data as Uint8Array<ArrayBuffer>|undefined,
    }),!data)
  }
  create(project:Project, creationKey?:string,projectId?:string) {
    return this.request<Room & {revision:number}>('/api/rooms'+(projectId?'?project='+validId(projectId):''),creationKey,'POST',project)
  }
  /** Members who can be named in a work. Empty for someone who holds only a link. */
  people(room:Room) {return this.request<{people:{id:string;name:string;role:'owner'|'edit'|'comment'|'read'}[]}>('/api/rooms/'+validId(room.id)+'/people',room.key)}
  /** Titles and the words of drafts. `excerpt` shows the match. */
  search(query:string,projectId?:string) {
    return this.request<{rooms:(RoomSummary&{excerpt?:string})[]}>('/api/rooms?q='+encodeURIComponent(query)+(projectId?'&project='+validId(projectId):''))
  }
  /** The spaces and projects this grant can use. A project holds works together, like a folder. */
  session() {
    return this.request<{activeProject?:string;workspaces:{id:string;name:string;role:string;projects:{id:string;name:string}[]}[]}>('/api/session')
  }
  createProject(name:string,workspace:string) {
    return this.request<{id:string;name:string}>('/api/projects',undefined,'POST',{name,workspace})
  }
  /** To the top of a project in the same space. Who can open the work does not change. */
  moveToProject(room:Room,project:string) {
    return this.request<{id:string;projectId:string}>('/api/rooms/'+validId(room.id)+'/project',room.key,'PUT',{project:validId(project)})
  }
  rooms(projectId?:string) {
    return this.request<{rooms:RoomSummary[]}>('/api/rooms'+(projectId?'?project='+validId(projectId):''))
  }
  /** Set a 20-minute, single-room cookie in an isolated browser context. The page URL contains no credential. */
  async preparePreview(room:Room,request:{post(url:string,options:{headers:Record<string,string>;maxRedirects:number}):Promise<{ok():boolean;status():number}>}) {
    if(!this.#workspace)throw new RequestError(403,'请使用空间的 Agent 凭证。')
    const id=validId(room.id)
    const response=await request.post(this.origin+'/api/rooms/'+id+'/browser',{
      headers:{Authorization:'Bearer '+this.#workspace},maxRedirects:0,
    })
    if(!response.ok()) throw apiError(response.status(),false)
    return this.origin+'/room/'+id
  }
  compose(composition:unknown,projectId?:string) {
    return this.request<Room & {revision:number}>('/api/compose'+(projectId?'?project='+validId(projectId):''),undefined,'POST',composition)
  }
  composition(room:Room) {
    return this.request<{revision:number;publishedRevision?:number|null;composition:unknown}>('/api/rooms/'+validId(room.id)+'/composition',room.key)
  }
  replaceComposition(room:Room,composition:unknown,revision:number){
    return this.request<{revision:number}>('/api/rooms/'+validId(room.id)+'/composition',room.key,'PUT',{revision,composition})
  }
  /** Apply one revision of changes to a live document or board without restarting other editors. */
  patchComposition(room:Room,changes:readonly NativeEdit[],revision:number){
    return this.request<{revision:number}>('/api/rooms/'+validId(room.id)+'/composition',room.key,'PATCH',{revision,changes})
  }
  read(room:Room){return this.request<Snapshot>('/api/rooms/'+validId(room.id),room.key)}
  readWithAccess(room:Room){
    return this.request<Snapshot & {access:'edit'|'comment'|'read';canInvite:boolean}>('/api/rooms/'+validId(room.id)+'?access=1',room.key)
  }
  save(room:Room,draft:Project,revision:number){
    return this.request<{revision:number}>('/api/rooms/'+validId(room.id),room.key,'PUT',{revision,draft})
  }
  publish(room:Room,revision:number){
    return this.request<{revision:number}>('/api/rooms/'+validId(room.id)+'/publish',room.key,'POST',{revision})
  }
  unpublish(room:Room,revision:number) {
    return this.request<{revision:number}>('/api/rooms/'+validId(room.id)+'/unpublish',room.key,'POST',{revision})
  }
  history(room:Room){return this.request<HistoryEntry[]>('/api/rooms/'+validId(room.id)+'/history',room.key)}
  renameVersion(room:Room,revision:number,label:string,expected=''){
    return this.request<{revision:number;label:string}>('/api/rooms/'+validId(room.id)+'/history/'+Number(revision),
      room.key,'PATCH',{label,expected})
  }
  version(room:Room,revision:number){return this.request<Project>('/api/rooms/'+validId(room.id)+'/history/'+Number(revision),room.key)}
  restore(room:Room,from:number,revision:number){
    return this.request<Snapshot>('/api/rooms/'+validId(room.id)+'/restore',room.key,'POST',{from,revision})
  }
  comments(room:Room){
    return this.request<RoomComment[]>('/api/rooms/'+validId(room.id)+'/comments',room.key)
  }
  comment(room:Room,text:string,details:{id?:string;parentId?:string;author?:string;anchor?:string;person?:boolean}={}){
    return this.request<RoomComment>('/api/rooms/'+validId(room.id)+'/comments',room.key,'POST',{...details,text})
  }
  resolve(room:Room,id:string,resolved=true){
    return this.request<RoomComment>('/api/rooms/'+validId(room.id)+'/comments/'+validId(id),room.key,'PATCH',{resolved})
  }
  /** Choices, verdicts and cell values, with every round people have submitted. */
  /** Casts this person's vote in a poll, or takes it back with null. */
  vote(room:Room,poll:string,options:string[]|null,author?:string,anonymous?:boolean){
    return this.request<{target:string;value:string[]|null}>('/api/rooms/'+validId(room.id)+'/feedback',room.key,'PUT',{target:poll,kind:'vote',value:options,author,anonymous})
  }
  feedback(room:Room){return this.request<Feedback>('/api/rooms/'+validId(room.id)+'/feedback',room.key)}
  /** The same, with what people are trying on a web page. */
  trials(room:Room){return this.request<Feedback>('/api/rooms/'+validId(room.id)+'/feedback?edits=1',room.key)}
  /** Says a round's trials on a web page are now in the code, which takes them off the page. */
  finishEdits(room:Room,round:number){
    return this.request<FeedbackRound>('/api/rooms/'+validId(room.id)+'/feedback/'+Number(round),room.key,'PATCH',{done:true})
  }
  /** Needs comment access. A null value clears the decision. */
  decide(room:Room,target:string,kind:FeedbackKind,value:unknown,details:{note?:string;author?:string;text?:string|null}={}){
    return this.request<FeedbackEntry>('/api/rooms/'+validId(room.id)+'/feedback',room.key,'PUT',{...details,target,kind,value})
  }
  submitFeedback(room:Room,details:{note?:string;author?:string;all?:boolean;edits?:string[]}={}){
    return this.request<FeedbackRound>('/api/rooms/'+validId(room.id)+'/feedback',room.key,'POST',details)
  }
  withdrawFeedback(room:Room,round:number){
    return this.request<FeedbackRound>('/api/rooms/'+validId(room.id)+'/feedback/'+Number(round),room.key,'DELETE')
  }
  /** Tell people that an agent has the round. They can no longer withdraw it. */
  receiveFeedback(room:Room,round:number){
    return this.request<FeedbackRound>('/api/rooms/'+validId(room.id)+'/feedback/'+Number(round),room.key,'PATCH',{received:true})
  }
  /** Any file up to 25 MiB. The server names it by its contents, so `src` also says what kind of file it is. */
  async uploadAsset(room:Room,bytes:Uint8Array):Promise<{src:string;bytes:number}>{
    const headers=new Headers({'Content-Type':'application/octet-stream'}), token=room.key||this.#workspace
    if(token) headers.set('Authorization','Bearer '+token)
    const response=await fetch(this.origin+'/api/rooms/'+validId(room.id)+'/assets',{method:'POST',headers,body:bytes as Uint8Array<ArrayBuffer>,
      cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(300000)})
    const result=await response.json().catch(()=>({})) as {src?:string;bytes?:number;message?:string}
    if(!response.ok||!result.src) throw result.message?new RequestError(response.status,result.message):apiError(response.status,false)
    return {src:result.src,bytes:Number(result.bytes)}
  }
  /** PNG, JPEG, WebP or GIF. Put the returned src in an image block or an option. */
  async uploadImage(room:Room,data:Uint8Array){
    if(!pictureType(data)) throw new RequestError(400,'请上传 PNG、JPEG、WebP 或 GIF 图片。')
    return this.uploadAsset(room,data)
  }
  /** An address a player or a download link can use without headers. With an invitation it works for one file, for an hour. */
  assetLink(room:Room,src:string){
    return this.request<{url:string}>('/api/rooms/'+validId(room.id)+'/assets/'+assetPath(src),room.key,'POST')
  }
  /** A copy made from a public work brings its files with this. Nothing private comes along. */
  copyAssets(room:Room,from:string){
    return this.request<{adopted:true}>('/api/rooms/'+validId(room.id)+'/assets/adopt',room.key,'POST',{from:validId(from)})
  }
  /** The picture behind an asset address. Published pictures are fetched without credentials. */
  async image(room:Room,src:string,published=false){
    const [,hash,type]=/^asset:([a-f0-9]{64})\.(png|jpg|webp|gif)$/.exec(src)??[]
    if(!hash) throw new RequestError(400,'图片地址无效。')
    const headers=new Headers(), token=room.key||this.#workspace
    if(token&&!published) headers.set('Authorization','Bearer '+token)
    const response=await fetch(this.origin+'/api/'+(published?'p/':'rooms/')+validId(room.id)+'/assets/'+hash+'-'+type,
      {headers,credentials:published?'omit':'same-origin',redirect:'error',signal:AbortSignal.timeout(20000)})
    if(!response.ok) throw apiError(response.status,false)
    return response.blob()
  }
  grant(room:Room,access:Access='comment'){
    return this.request<Room & {access:Access;inviteId:string}>('/api/rooms/'+validId(room.id)+'/invite',room.key,'POST',{access})
  }
  invites(room:Room) {
    return this.request<{inviteId:string;access:Access;createdAt:string}[]>('/api/rooms/'+validId(room.id)+'/invite',room.key)
  }
  revoke(room:Room,inviteId:string) {
    return this.request<{revoked:true}>('/api/rooms/'+validId(room.id)+'/invite/'+validId(inviteId),room.key,'DELETE')
  }
  loadPublished(id:string){return this.request<Project>('/api/p/'+validId(id))}
  inviteUrl(room:Room){return this.origin+'/room/'+validId(room.id)+(room.key?'#edit='+encodeURIComponent(room.key):'')}
  publicUrl(id:string){return this.origin+'/p/'+validId(id)}
}
