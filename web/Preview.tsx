import { Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {createPortal} from 'react-dom'
import { manifest, type Project, type Room } from '../src/domain'
import { compileEditable, compileHtml, inspectable, prelude } from './preview/prelude'
import { InspectContext } from './edit/link'
import { attachBridge, type Settled } from './preview/bridge'
import { usePictures } from './preview/pictures'
import { pageAnchors } from './preview/places'
import { ReviewContext } from './review'
import { client } from './session'
import { preloadable } from './shell/preload'
import { Cover, Outline, Rows } from './shell/Wait'

export type PreviewProps={project:Project;publishedId?:string;room?:Room
  /** What to draw over the page until it has loaded. Only for a page that is a work of its own. */
  cover?:string}
type FrameProps=PreviewProps & {html:string; scripts?:boolean; onPage?:(path:string)=>void}

// Chrome refuses an address over 2 MiB. A larger page opens from memory; the sandbox keeps it just as isolated.
const longest=2_000_000

/** A page inside a document gets a plain block, since the document is already there. */
const Waiting=({cover,publishedId}:Pick<PreviewProps,'cover'|'publishedId'>)=>cover?<Outline look={cover} open={!!publishedId}/>:<Rows label="正在打开" shape="box" style={{height:'100%'}}/>

function saveFile(file:File) {
  const link=document.createElement('a')
  link.href=URL.createObjectURL(file)
  link.download=file.name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

export function Frame({html,scripts=true,project,publishedId,room,onPage,cover}:FrameProps) {
  const [loaded,load]=useState(false)
  const [destination,show]=useState<URL|File>()
  const ask=useCallback((next:URL|File)=>show(current=>current??next),[])
  const inspect=useContext(InspectContext)
  // A page of a package is not compiled here, so the script that answers about elements is added on the way in.
  const inspector=publishedId?undefined:inspect?.code
  // A data URL has no editor base URI. srcdoc can inherit the editor's location.
  const url=useMemo(()=>{
    const doc=(project.kind==='bundle'?prelude(scripts,!publishedId,true,inspector)+html:html).toWellFormed()
    const data=doc.length<longest?'data:text/html;charset=utf-8,'+encodeURIComponent(doc):''
    return data&&data.length<longest?data:URL.createObjectURL(new Blob([doc],{type:'text/html;charset=utf-8'}))
  },[html,project.kind,publishedId,scripts,inspector])
  useEffect(()=>()=>{if(url.startsWith('blob:'))URL.revokeObjectURL(url)},[url])
  const access=manifest(project)
  const connection=useRef<ReturnType<typeof attachBridge>|undefined>(undefined)
  const anchors=useRef<ReturnType<typeof pageAnchors>|undefined>(undefined)
  const mount=useCallback((frame:HTMLIFrameElement|null)=>{
    if(!frame) {
      inspect?.detach()
      connection.current?.close()
      connection.current=undefined
      anchors.current?.dispose()
      anchors.current=undefined
    // A page inside a document is part of that document's own places.
    } else if(room&&!publishedId&&!frame.closest('.ink-native')) anchors.current=pageAnchors(frame)
  },[room,publishedId,inspect])
  const review=useContext(ReviewContext)
  const latest=useRef(review)
  latest.current=review
  const values=useCallback(():Settled|undefined=>room&&!publishedId?{
    get:async name=>(await client.feedback(room)).entries.find(item=>item.target==='page/'+name)?.value??null,
    set:(name,value)=>latest.current.canDecide?latest.current.decide('page/'+name,'values',value):Promise.resolve(false),
  }:undefined,[room,publishedId])
  return <><iframe key={JSON.stringify([publishedId,room?.id,access])+url}
    ref={mount} title="作品预览" sandbox={scripts?'allow-scripts allow-forms':''}
    referrerPolicy="no-referrer" src={url}
    onLoad={event=>{
      load(true)
      const frame=event.currentTarget.contentWindow
      if(!frame||!scripts||connection.current) return
      connection.current=attachBridge(frame,access,publishedId,{room,onPage,review:ask,values,inspected:inspect?.receive},places=>anchors.current?.update(places),words=>anchors.current?.selected(words),key=>anchors.current?.opened(key),value=>anchors.current?.picked(value))
      anchors.current?.connect(connection.current)
      inspect?.attach(event.currentTarget,connection.current.inspect)
    }}
    style={{display:'block',width:'100%',height:'100%',border:0,background:'white'}}/>
    {cover&&<Cover look={cover} open={!!publishedId} done={loaded}/>}
    {destination&&createPortal(<dialog className="if-ui if-external" aria-label={destination instanceof File?'下载作品生成的文件':'打开外部链接'}
      ref={node=>{if(node&&!node.open)node.showModal()}}
      onKeyDown={e=>e.stopPropagation()} onClose={()=>show(undefined)}>
      {destination instanceof File?<div className="if-stack">
        <h2>下载作品生成的文件？</h2>
        <p>{destination.name} · {Math.ceil(destination.size/1024)} KiB</p>
        <div className="if-actions">
          <button className="if-secondary" onClick={e=>e.currentTarget.closest('dialog')?.close()}>取消</button>
          <button className="if-primary" onClick={e=>{
            e.currentTarget.closest('dialog')?.close()
            saveFile(destination)
          }}>确认下载</button>
        </div>
      </div>:<div className="if-stack">
        <h2>前往 {destination.host}？</h2>
        <p>{destination.href}</p>
        <div className="if-actions">
          <button className="if-secondary" onClick={e=>e.currentTarget.closest('dialog')?.close()}>取消</button>
          <a className="if-primary" target="_blank" rel="noopener noreferrer" href={destination.href}
            referrerPolicy="no-referrer" onClick={e=>e.currentTarget.closest('dialog')?.close()}>打开网页</a>
        </div>
      </div>}
    </dialog>,document.body)}
  </>
}

function renderer(compile:(project:Project,runtime:string,demo:boolean)=>{html:string;scripts:boolean},runtime='') {
  return function Compiled(props:PreviewProps) {
    const {publishedId}=props
    const project=usePictures(props.project,props.room,publishedId)
    const result=useMemo(()=>{
      try { return project&&compile(project,runtime,!publishedId) }
      catch(error) {return {error:String(error)}}
    },[project,publishedId])
    if(!result) return <Waiting {...props}/>
    if('error' in result) return <pre role="alert" style={{whiteSpace:'pre-wrap',padding:20}}>{result.error}</pre>
    return <Frame {...props} {...result}/>
  }
}

const Html=renderer(compileHtml)
// Fetched only for someone who may edit, so the script never reaches a public page.
export const loadInspector=async()=>(await import('./preview/inspect.js?raw')).default
const EditableHtml=preloadable(async()=>({default:renderer(compileEditable,await loadInspector())}))
const Markdown=preloadable(async()=>({default:renderer((await import('./preview/markdown')).compileMarkdown)}))
const ReactApp=preloadable(async()=>{
  const [compiler,runtime]=await Promise.all([import('./compiler'),import('./preview/runtime.generated.js?raw')])
  return {default:renderer(compiler.compileProject,runtime.default)}
})
const EditableReactApp=preloadable(async()=>{
  const [compiler,runtime,inspector]=await Promise.all([import('./compiler'),import('./preview/runtime.generated.js?raw'),loadInspector()])
  return {default:renderer((project,code,demo)=>inspectable(compiler.compileProject(project,code,demo),inspector),runtime.default)}
})
export const preparePreview=async(kind:Project['kind'])=>{
  if(kind==='react') await ReactApp.fetch()
  if(kind==='markdown') await Markdown.fetch()
}

export function Preview(props:PreviewProps) {
  const editable=useContext(InspectContext)
  const App=props.project.kind==='react'?editable?EditableReactApp:ReactApp:props.project.kind==='markdown'?Markdown:editable?EditableHtml:Html
  return <Suspense fallback={<Waiting {...props}/>}><App {...props}/></Suspense>
}
