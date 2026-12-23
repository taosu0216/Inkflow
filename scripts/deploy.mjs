import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {parseEnv} from 'node:util'

const env=process.env
const value=name=>env[name]?.trim()||fail('缺少 '+name)
function fail(message){ throw Error(message) }
function run(command,args) {execFileSync(command,args,{stdio:'inherit'})}

const domain=value('INKFLOW_DOMAIN'),database=value('INKFLOW_DB_ID'),bucket=value('INKFLOW_BUCKET')
const production=process.argv.includes('--production')
const name=production ? value('INKFLOW_WORKER') : env.INKFLOW_WORKER||'inkflow-test'
if(production && name==='inkflow-test' || !production && name==='inkflow-prod') {
  fail('发布命令与目标环境不一致，请核对 INKFLOW_WORKER。')
}
const dryRun=process.argv.includes('--dry-run')
const secretFile=resolve(value('INKFLOW_SECRETS_FILE'))
const secrets=parseEnv(readFileSync(secretFile,'utf8'))
if(!/^[a-z0-9.-]+\.[a-z]+$/i.test(domain)||!name||!/^[\da-f-]{36}$/i.test(database))fail('请核对域名和数据库编号。')
if(!/^[\w-]{32,128}$/.test(secrets.ROOM_CREATE_KEY||'')||
  Buffer.from(secrets.CONNECTOR_CIPHER||'','base64').length!==32)fail('请准备创建密钥和 32 字节的连接器加密密钥。')
if(!/^\S{32,128}$/.test(secrets.BETTER_AUTH_SECRET||''))fail('请在密钥文件里准备 BETTER_AUTH_SECRET（至少 32 个字符），登录要用它。')
const known=['ROOM_CREATE_KEY','CONNECTOR_CIPHER','INKFLOW_OAUTH','CONNECTORS_TOKEN','BETTER_AUTH_SECRET','RESEND_API_KEY','MAIL_FROM','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','CONNECTORS_GOOGLE_CLIENT_ID','CONNECTORS_GOOGLE_CLIENT_SECRET','CONNECTORS_GOOGLE_SERVICES']
if(Object.keys(secrets).some(key=>!known.includes(key))) {
  fail('请为该站点单独准备一份密钥文件，移除其他配置。')
}
// The gateway is bound and its password given together, or the site runs without one.
if(!env.INKFLOW_CONNECTORS!==!secrets.CONNECTORS_TOKEN) fail('INKFLOW_CONNECTORS 和密钥文件里的 CONNECTORS_TOKEN 要一起填写。')
// Each way of signing in needs both of its values. Without them the site simply does not offer it.
for(const [first,second] of [['RESEND_API_KEY','MAIL_FROM'],['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET'],['CONNECTORS_GOOGLE_CLIENT_ID','CONNECTORS_GOOGLE_CLIENT_SECRET']]) {
  if(!secrets[first]!==!secrets[second]) fail(first+' 和 '+second+' 要一起填写。')
}
if(!secrets.RESEND_API_KEY) console.log('没有配置发信：正式站不会显示邮箱登录。')
if(!secrets.GOOGLE_CLIENT_ID) console.log('没有配置 Google 登录：页面不会显示 Google 按钮。')
// Google's client numbers begin with the number of the Cloud project they belong to. Mail and calendar
// permissions on the sign-in project would send it back to review.
if(secrets.CONNECTORS_GOOGLE_CLIENT_ID&&secrets.CONNECTORS_GOOGLE_CLIENT_ID.split('-')[0]===secrets.GOOGLE_CLIENT_ID?.split('-')[0]) {
  fail('CONNECTORS_GOOGLE_CLIENT_ID 要用单独的 Google Cloud 项目，不能和登录用的是同一个。')
}
// Said in full on a public site, so that no service appears before Google has let its permissions through.
if(!secrets.CONNECTORS_GOOGLE_CLIENT_ID!==!secrets.CONNECTORS_GOOGLE_SERVICES||
  secrets.CONNECTORS_GOOGLE_SERVICES?.split(',').some(name=>!['gmail','googlecalendar'].includes(name.trim()))) {
  fail('CONNECTORS_GOOGLE_SERVICES 要和 CONNECTORS_GOOGLE_CLIENT_ID 一起填写，写明开放哪些：gmail、googlecalendar，用逗号分开。')
}

run('npm',['run','check'])
run('npm',['run','build'])
run('cf',['build'])
const root=resolve('.cloudflare/output/v1/workers/default')
const config=JSON.parse(readFileSync(join(root,'worker.config.json'),'utf8'))
const domains=env.INKFLOW_WWW==='on' ? [domain,'www.'+domain] : [domain]
if(config.name!==name||config.domains.length!==domains.length||!domains.every(d=>config.domains.includes(d))||
  config.env.DB.id!==database||config.env.BUNDLES.name!==bucket)fail('构建结果和目标站点不一致。')

// The sending address is printed on every letter, and the names of services are on the page. Everything else in the file stays private.
const publicDir=join(root,'assets'),privateValues=[database,...Object.entries(secrets).filter(([key])=>!['MAIL_FROM','CONNECTORS_GOOGLE_SERVICES'].includes(key)).map(([,value])=>value)].filter(Boolean)
for(const asset of readdirSync(publicDir,{recursive:true})) {
  const file=join(publicDir,asset)
  if(!statSync(file).isFile())continue
  if(!/^(?:assets\/[\w.-]+\.(js|mjs|css|woff2|svg|webp|png|bin|wasm)|pdfjs\/(?:cmaps|fonts|wasm|iccs)\/(?:LICENSE\w*|[\w-]+\.(?:bcmap|pfb|ttf|wasm|js|icc))|index\.html|inkflow\.svg|og\.jpg|llms\.txt|guide\/[a-z]+\.md|docs\/(?:[a-z]+\.(?:html|md)|page\.js)|openapi\.json|home\/(?:agents|people|fonts)\/[a-z0-9]+\.(?:svg|webp|woff2)|\.well-known\/agent-skills\/(?:index\.json|inkflow\/SKILL\.md)|inkflow\.mjs|sdk\.js|inkflow\.d\.ts|inkflow\.schema\.json)$/.test(asset))fail('检查发布目录中额外的文件。')
  const data=readFileSync(file)
  if(privateValues.some(value=>data.includes(value))) fail('前端文件含有不应公开的配置。')
}
if(dryRun) {
  console.log('构建与站点检查通过。未改动云端资源。')
} else {
  run('cf',['d1','migrations','apply',database,'--dir','migrations'])
  run('cf',['deploy','--prebuilt','--provision=false','--secrets-file',secretFile])
  // A newly bound domain may not resolve yet. Only retry the read, never the deployment.
  const url='https://'+domain+'/api/health'
  for(let attempt=1;attempt<=6;attempt++) {
    try {
      const health=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)})
      if(!health.ok||!(await health.json()).ok) fail('服务未就绪，HTTP '+health.status)
      console.log('站点可以访问 https://'+domain)
      break
    } catch(error) {
      if(attempt===6) throw new Error('Cloudflare 已接收发布。请检查域名、证书和 '+url+'，无需重复上传。',{cause:error})
      await delay(5000)
    }
  }
}
