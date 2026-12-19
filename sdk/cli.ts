import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { InkflowClient, RequestError, type Room } from './client.ts'
import { parseProject, sourcePathIssue, validateProject, manifest, type Project } from '../src/domain.ts'

const privateFile='.inkflow.local.json'
const help={
  usage:'node sdk/cli.ts COMMAND',
  commands:{
    'init DIR [html|markdown|react]':'创建新作品目录，默认 HTML',
    'check DIR':'检查文件清单、大小和权限声明，不联网',
    discover:'查询服务提供的连接器和输入选项',
    'push DIR':'首次创建作品，之后按本地版本保存草稿。不会发布',
    'pull NEW_DIR [FROM_DIR]':'从其他工作目录或 INKFLOW_INVITE_URL 读取草稿，目标目录必须不存在',
    'publish DIR':'公开最后保存的版本。全部文件都会公开，本地有改动时拒绝发布',
    'invite DIR':'显示含编辑权限的链接，禁止放入公开日志',
  },
  environment:{
    INKFLOW_ORIGIN:'HTTPS 服务地址，本机开发可使用 http://127.0.0.1:8787',
    INKFLOW_CREATE_KEY:'空间内生成的 Agent 凭证，或首次 push 的专属创建授权',
    INKFLOW_PROJECT:'新建作品的目标项目编号，可省略',
    INKFLOW_INVITE_URL:'仅 pull 不带来源目录时使用，服务地址必须与 INKFLOW_ORIGIN 一致',
  },
}
class CliError extends Error {
  code:string
  constructor(code:string,message:string){super(message);this.code=code}
}
function fail(code:string,message:string):never {throw new CliError(code,message)}

const stat=(path:string)=>lstatSync(path,{throwIfNoEntry:false})
function directory(path:string) {
  if(!stat(path)?.isDirectory())fail('unsafe_directory','请选择真实目录，不能使用符号链接。')
  return path
}
function read(path:string,restricted=false) {
  const file=stat(path)
  if(!file?.isFile() || file.nlink!==1 || file.size>128*1024)fail('unsafe_file','文件缺失、过大或使用了链接。请检查文件清单。')
  if(restricted && (file.mode & 0o077))fail('private_permissions','请将编辑授权文件的权限设为仅本人可读写。')
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(path))
}
function json(path:string,restricted=false) {
  const text=read(path,restricted)
  try{return JSON.parse(text)}
  catch{fail('invalid_json',restricted?'本地编辑授权文件格式错误。':'作品清单不是有效的 JSON。')}
}

function sourcePath(root:string,name:string,loading:boolean){
  if(typeof name!=='string'||sourcePathIssue(name))fail('unsafe_path','文件清单包含无效路径或敏感文件，请移除。')
  let path=join(root,'src')
  for(const part of name.split('/')){
    if(loading)directory(path)
    path=join(path,part)
  }
  return path
}

function validate(input:unknown){
  const project=parseProject(input)
  if(!project)fail('invalid_project','请检查标题和入口文件。作品最多 32 个文件，合计 96 KiB。')
  const errors=validateProject(project)
  if(errors.length)fail('invalid_project',errors.join(' '))
  return project
}

function load(root:string){
  const config=json(join(directory(root),'project.json'))
  const names=config?.files
  if(!Array.isArray(names)||!names.length||names.length>32||new Set(names).size!==names.length)
    fail('invalid_files','清单的 files 需列出 1 至 32 个不重复的文件名。')
  const files=Object.fromEntries(names.map(name=>[name,read(sourcePath(root,name,true))]))
  return validate({title:config.title,kind:config.kind,files})
}

function writeProject(root:string,project:Project) {
  const names=Object.keys(project.files)
  const targets=names.map(name=>sourcePath(root,name,false))
  if(stat(root))fail('target_exists','目标目录已存在。请指定新目录。')
  mkdirSync(root)
  writeFileSync(join(root,'.gitignore'),privateFile+'*\n',{flag:'wx'})
  writeFileSync(join(root,'project.json'),JSON.stringify({title:project.title,kind:project.kind,files:names},null,2)+'\n',{flag:'wx'})
  targets.forEach((target,index)=>{
    mkdirSync(dirname(target),{recursive:true})
    writeFileSync(target,project.files[names[index]],{flag:'wx'})
  })
}

function starter(kind='html'):Project{
  const title='我的作品'
  if(kind==='markdown') return {title,kind,files:{'index.md':'# 我的作品\n\n在这里写下第一段内容。\n'}}
  if(kind==='react') return {title,kind,files:{'main.tsx':'export default function App() { return <h1>我的作品</h1> }\n'}}
  if(kind==='html') return {title,kind,files:{'index.html':'<!doctype html>\n<html lang="zh-CN"><meta charset="utf-8"><title>我的作品</title>\n<h1>我的作品</h1>\n</html>\n'}}
  fail('invalid_kind','请选择 html、markdown 或 react。')
}

type Saved = Room & {revision:number;origin:string}
function configuredOrigin() {
  return process.env.INKFLOW_ORIGIN || fail('missing_origin','请先设置 INKFLOW_ORIGIN 服务地址。')
}
function workspaceToken(){
  const token=process.env.INKFLOW_CREATE_KEY
  if(!token||!/^ink_[\w-]{43}$/.test(token))return
  configuredOrigin()
  return token
}
function checkRoom(room:Room) {
  if(typeof room?.id!=='string'||typeof room.key!=='string'||!/^[-\w]+$/.test(room.id)||(!/^[-\w]+$/.test(room.key)&&!(room.key===''&&workspaceToken())))
    fail('invalid_room','编辑授权无效，请检查完整邀请链接。')
}
function loadRoom(root:string):Saved {
  const saved=json(join(directory(root),privateFile),true)
  checkRoom(saved)
  if(typeof saved.origin!=='string'||!Number.isSafeInteger(saved.revision)||saved.revision<1)
    fail('invalid_room','编辑授权文件缺少服务地址或版本号。')
  const origin=new InkflowClient(saved.origin).origin
  if(process.env.INKFLOW_ORIGIN && origin!==new InkflowClient(configuredOrigin()).origin)
    fail('origin_mismatch','当前服务地址和作品的保存地址不同。')
  return saved
}
function storeRoom(root:string,client:InkflowClient,room:Room,revision:number) {
  checkRoom(room)
  const path=join(root,privateFile)
  const tmp=path+'.'+crypto.randomUUID()
  writeFileSync(tmp,JSON.stringify({origin:client.origin,id:room.id,key:room.key,revision}),{flag:'wx',mode:0o600})
  renameSync(tmp,path)
}
function invite(){
  const client=new InkflowClient(configuredOrigin())
  const url=URL.parse(process.env.INKFLOW_INVITE_URL||'')
  const match=url?.pathname.match(/^\/room\/([\w-]+)\/?$/)
  if(!url||url.origin!==client.origin||url.username||url.password||!match)
    fail('invalid_invite','请提供同一服务的 INKFLOW_INVITE_URL，或指定本地来源目录。')
  const room={origin:client.origin,id:match[1],key:new URLSearchParams(url.hash.slice(1)).get('edit')||''}
  checkRoom(room)
  return room
}

function summarize(project:Project){
  return {files:Object.keys(project.files),bytes:Buffer.byteLength(JSON.stringify(project)),permissions:manifest(project)}
}

async function main(args:string[]){
  const [cmd,root,option]=args
  if(!cmd || ['help','-h','--help'].includes(cmd))return help
  if(cmd==='discover'&&!root)return new InkflowClient(configuredOrigin()).discover()
  if(!root||args.length>3||(args.length===3&&!['init','pull'].includes(cmd)))fail('usage','请运行 help 查看命令和参数。')
  if(cmd==='init'){
    const project=starter(option)
    writeProject(root,project)
    return summarize(project)
  }
  if(cmd==='pull'){
    if(stat(root))fail('target_exists','目标目录已存在。请指定新目录。')
    const room=option?loadRoom(option):invite()
    const client=new InkflowClient(room.origin,workspaceToken())
    const {draft,revision}=await client.read(room)
    if(draft.kind==='bundle')fail('use_bundle','该作品使用 ZIP 包，请用 bundle pull 获取源码。')
    const project=validate(draft)
    writeProject(root,project)
    storeRoom(root,client,room,revision)
    return {id:room.id,revision,...summarize(project)}
  }
  if(cmd==='invite'){
    const room=loadRoom(root)
    return {inviteUrl:new InkflowClient(room.origin).inviteUrl(room)}
  }
  if(!['push','publish','check'].includes(cmd))fail('usage','请运行 help 查看支持的命令。')
  const project=load(root)
  if(cmd==='check')return summarize(project)
  const saved=stat(join(root,privateFile))?loadRoom(root):null
  if(cmd==='publish'){
    if(!saved)fail('not_saved','请先用 push 保存草稿。')
    const client=new InkflowClient(saved.origin,workspaceToken())
    const latest=await client.read(saved)
    if(latest.revision!==saved.revision)throw new RequestError(409,'远端已有新版本，请用 pull 读取最新草稿。')
    if(!isDeepStrictEqual(project,latest.draft))fail('unsaved_changes','本地文件和已保存版本不同，请先检查并推送修改。')
    const {revision}=await client.publish(saved,saved.revision)
    return {id:saved.id,revision,publicUrl:client.publicUrl(saved.id)}
  }
  const client=new InkflowClient(saved?.origin || configuredOrigin(),workspaceToken())
  if(!read(join(root,'.gitignore')).split(/\r?\n/).some(line=>line===privateFile||line===privateFile+'*'))
    fail('private_file_not_ignored','请在作品的 .gitignore 中加入 .inkflow.local.json*。')
  const room=saved?{...saved,...await client.save(saved,project,saved.revision)}:await client.create(project,process.env.INKFLOW_CREATE_KEY,process.env.INKFLOW_PROJECT)
  storeRoom(root,client,room,room.revision)
  return {id:room.id,revision:room.revision,created:!saved}
}

try {
  console.log(JSON.stringify({ok:true,...await main(process.argv.slice(2))}))
} catch(error) {
  const detail=error instanceof RequestError?{code:error.status===409?'revision_conflict':'request_error',status:error.status,message:error.message}
    :error instanceof CliError?{code:error.code,message:error.message}
    :{code:'operation_failed',message:'操作失败。请检查文件权限、服务地址和网络连接。'}
  console.error(JSON.stringify({ok:false,...detail}))
  process.exitCode=1
}
