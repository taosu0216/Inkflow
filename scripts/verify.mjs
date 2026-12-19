import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {createLocalKeys} from './local.mjs'

const flags=new Set(process.argv.slice(2))
for(const name of flags)if(!['--external','--webkit','--portable','--no-browser'].includes(name)){
  throw Error('未知选项 '+name)
}
const children=new Set()
function child(command,args,env=process.env){
  const p=spawn(command,args,{env,stdio:['ignore','inherit','inherit']})
  children.add(p)
  p.on('exit',()=>children.delete(p))
  return p
}
async function run(command,args,env) {
  const [code]=await once(child(command,args,env),'exit')
  if(code!==0) throw Error(command+' 检查未通过')
}
async function freePort(){
  const socket=createServer()
  socket.listen(0,'127.0.0.1')
  await once(socket,'listening')
  const port=socket.address().port
  socket.close()
  await once(socket,'close')
  return port
}
async function ready(worker,url) {
  const until=Date.now()+60000
  while(worker.exitCode===null&&Date.now()<until) {
    try {
      const r=await fetch(url+'/api/health',{signal:AbortSignal.timeout(1500)})
      if(r.ok&&(await r.json()).ok)return
    } catch {}
    await wait(150)
  }
  throw Error('本机测试服务未启动。')
}
mkdirSync('.wrangler',{recursive:true})
const folder=mkdtempSync(resolve('.wrangler/verify-'))
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'))
const path=join(folder,'wrangler.jsonc')
config.main=resolve(config.main)
// Other browser runs and the developer's open tabs still reference their own hashed JS files.
config.assets.directory=join(folder,'dist')
config.d1_databases[0].migrations_dir=resolve('migrations')
if(flags.has('--portable'))delete config.worker_loaders
delete config.$schema
writeFileSync(path,JSON.stringify(config))
const {ROOM_CREATE_KEY}=createLocalKeys(join(folder,'.dev.vars'))
const db=['--config',path,'--local','--persist-to',join(folder,'state')]
const halt=()=>{for(const p of children)p.kill('SIGTERM')}
process.once('SIGINT',halt)
process.once('SIGTERM',halt)
try {
  await run('npm',['run','check'])
  await run('npm',['run','build','--','--outDir',config.assets.directory])
  await run('wrangler',['d1','migrations','apply',config.d1_databases[0].database_name,...db])
  const port=await freePort()
  const url='http://127.0.0.1:'+port
  const worker=child('wrangler',['dev',...db,'--port',String(port),'--inspector-port','0',
    '--ip','127.0.0.1','--log-level','error','--show-interactive-dev-session=false'])
  await ready(worker,url)
  const env={...process.env,ROOM_CREATE_KEY,ROOM_TEST_URL:url,
    INKFLOW_REMOTE_TEST:flags.has('--external')?'1':'0',INKFLOW_ENGINE:flags.has('--webkit')?'webkit':'chromium'}
  await run('npm',['test','--','--maxWorkers=2'],env)
  await run('npm',['--prefix','examples/service-desk','test'],env)
  const output='test-results/verify-'+env.INKFLOW_ENGINE+(flags.has('--portable')?'-portable':'-loader')
  if(!flags.has('--no-browser'))await run('playwright',['test','--workers=2','--output='+output],env)
} finally {
  const closed=[...children].map(p=>once(p,'exit'))
  halt()
  await Promise.allSettled(closed)
  rmSync(folder,{recursive:true,force:true})
}
