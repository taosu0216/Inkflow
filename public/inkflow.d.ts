/** Add this file to your local TypeScript source tree. The host injects the browser object. */
export type Json = null | boolean | number | string | Json[] | { [key:string]:Json }
export interface Actor {
  /** Stable within this artifact. Guest ids are preferences and do not prove membership. */
  id:string
  role:'owner'|'edit'|'comment'|'read'|'visitor'
  member:boolean
  mode:'preview'|'published'
}
export interface Row<Value=unknown> {
  id:string
  key:string
  value:Value
  version:number
  mine:boolean
}
export type Mutation = {collection:string;key:string;ifVersion?:number}&(
  {op:'put';value:Json} | {op:'remove'}
)
export interface Records {
  list<Value=unknown>(collection:string):Promise<Row<Value>[]>
  /** Omit ifVersion to overwrite. Zero requires an absent key. Other values require a matching version. */
  put<Value=unknown>(collection:string,key:string,value:Json,ifVersion?:number):Promise<Row<Value>[]>
  remove<Value=unknown>(collection:string,key:string,ifVersion?:number):Promise<Row<Value>[]>
  /** 1–16 writes. A failed operation rolls back all writes. A removal yields null. */
  batch(commands:Mutation[]):Promise<(Row|null)[]>
}
export interface InkflowService {
  actor():Promise<Actor>
  data:Records
  call<Result=unknown>(name:string,input:Record<string,Json>):Promise<Result>
}
export interface InkflowBrowser extends InkflowService {
  readonly demo:boolean
  data:Records & {
    /** Invalidation only. Re-read the collection after connecting and after each notification. */
    subscribe(collection:string,onChange:()=>void):()=>void
  }
  /** Values a reviewer settles on in a draft. They reach the agent with the review. */
  values:{
    /** Null when nothing is recorded, and always on a published page. */
    get<Value=Json>(name:string):Promise<Value|null>
    /** True once saved, false without permission or when saving fails. Null on a published page. A null value clears it. */
    set(name:string,value:Json):Promise<boolean|null>
  }
  run<Result=unknown>(path:string,input?:Json):Promise<Result>
  /** Available in ZIP projects. Resolve relative to the active page, or start at dist/ with /. */
  asset?(path:string):string
  openPage(path:string):Promise<void>
  /** Ask the reader to review an HTTPS destination after a user gesture. Does not navigate on its own. */
  openLink(url:string):Promise<void>
  /** Request a reader-confirmed download after a user gesture. Up to 4 MiB. */
  download(filename:string,contents:string|Blob|Uint8Array):Promise<void>
}
export interface InkflowServer {
  fetch(request:Pick<Request,'url'|'method'|'headers'|'json'|'text'>,env:{inkflow:InkflowService}):Response|Promise<Response>
}
declare global {
  interface Window { readonly inkflow: InkflowBrowser }
  const inkflow: InkflowBrowser
}
