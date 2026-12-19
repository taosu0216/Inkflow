import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {parseEnv} from 'node:util'

const env=process.env
const value=name=>env[name]?.trim()||fail('缺少 '+name)
function fail(message){ throw Error(message) }
function run(command,args) {execFileSync(command,args,{stdio:'inherit'})}

const domain=value('INKFLOW_DOMAIN'),database=value('INKFLOW_DB_ID'),bucket=value('INKFLOW_BUCKET')
const name=env.INKFLOW_WORKER||'inkflow-test'
const dryRun=process.argv.includes('--dry-run')
const secretFile=resolve(value('INKFLOW_SECRETS_FILE'))
const secrets=parseEnv(readFileSync(secretFile,'utf8'))
if(!/^[a-z0-9.-]+\.[a-z]+$/i.test(domain)||!name||!/^[\da-f-]{36}$/i.test(database))fail('请核对测试域名和数据库编号。')
if(!/^[\w-]{32,128}$/.test(secrets.ROOM_CREATE_KEY||'')||
  Buffer.from(secrets.CONNECTOR_CIPHER||'','base64').length!==32)fail('请准备创建密钥和 32 字节的连接器加密密钥。')
if(Object.keys(secrets).some(key=>!['ROOM_CREATE_KEY','CONNECTOR_CIPHER','INKFLOW_OAUTH'].includes(key))) {
  fail('请为测试站单独准备一份密钥文件，移除其他配置。')
}

run('npm',['run','check'])
run('npm',['run','build'])
run('cf',['build'])
const root=resolve('.cloudflare/output/v1/workers/default')
const config=JSON.parse(readFileSync(join(root,'worker.config.json'),'utf8'))
if(config.name!==name||config.domains.length!==1||config.domains[0]!==domain||
  config.env.DB.id!==database||config.env.BUNDLES.name!==bucket)fail('构建结果和目标站点不一致。')

const publicDir=join(root,'assets'),privateValues=[database,...Object.values(secrets)].filter(Boolean)
for(const asset of readdirSync(publicDir,{recursive:true})) {
  const file=join(publicDir,asset)
  if(!statSync(file).isFile())continue
  if(!/^(?:assets\/[\w.-]+\.(js|css|woff2|svg|webp|png)|index\.html|inkflow\.svg|llms\.txt|robots\.txt|sdk\.js|inkflow\.d\.ts|inkflow\.schema\.json)$/.test(asset))fail('检查发布目录中额外的文件。')
  const data=readFileSync(file)
  if(privateValues.some(value=>data.includes(value))) fail('前端文件含有不应公开的配置。')
}
if(dryRun) {
  console.log('构建与站点检查通过。未改动云端资源。')
} else {
  run('cf',['d1','migrations','apply',database,'--dir','migrations'])
  run('cf',['deploy','--prebuilt','--provision=false','--secrets-file',secretFile])
  const health=await fetch('https://'+domain+'/api/health',{redirect:'error',signal:AbortSignal.timeout(20000)})
  if(!health.ok||!(await health.json()).ok) fail('站点没有通过健康检查。')
  console.log('测试站可以访问 https://'+domain)
}
