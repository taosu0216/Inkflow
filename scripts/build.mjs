import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import {chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname} from 'node:path'
import {marked} from 'marked'

const require=createRequire(import.meta.url)
function put(file,content) {
  const data=Buffer.from(content)
  if(existsSync(file)&&readFileSync(file).equals(data)) return
  mkdirSync(dirname(file),{recursive:true})
  writeFileSync(file,data)
}
const cli=JSON.parse(readFileSync('packages/cli/package.json','utf8'))
async function bundle(entry,outputs,format,platform='browser') {
  const result=await build({entryPoints:[entry],bundle:true,minify:true,write:false,format,platform,target:'es2022',legalComments:'inline',
    define:{INKFLOW_VERSION:JSON.stringify(cli.version)}})
  for(const output of outputs) put(output,result.outputFiles[0].contents)
}
put('src/engine.generated.wasm',readFileSync(require.resolve('@jitl/quickjs-wasmfile-release-sync/wasm')))
await Promise.all([
  bundle('web/preview/runtime.ts',['web/preview/runtime.generated.js'],'iife'),
  bundle('sdk/public.ts',['public/sdk.js','packages/cli/sdk.js'],'esm'),
  bundle('sdk/agent.ts',['public/inkflow.mjs','packages/cli/inkflow.mjs'],'esm','node'),
])
chmodSync('packages/cli/inkflow.mjs',0o755)

// The same skill is read from the repository, the npm package and the site.
const skill=readFileSync('skills/inkflow/SKILL.md','utf8'), wellKnown='public/.well-known/agent-skills/'
put('packages/cli/skills/inkflow/SKILL.md',skill)
put(wellKnown+'inkflow/SKILL.md',skill)
put(wellKnown+'index.json',JSON.stringify({$schema:'https://schemas.agentskills.io/discovery/0.2.0/schema.json',skills:[{
  name:'inkflow',type:'skill-md',description:/^description: (.+)$/m.exec(skill)[1],url:'/.well-known/agent-skills/inkflow/SKILL.md',
  digest:'sha256:'+createHash('sha256').update(skill).digest('hex'),
}]},null,1)+'\n')

const escape=text=>text.replace(/[&<>"]/g,char=>'&#'+char.charCodeAt(0)+';')
const site=name=>'docs/site/'+name+'.md', guide=name=>'public/guide/'+name+'.md'
const order=[['开始',['start','agents','pricing'],site],['写法和接口',['document','board','page','bundle','data','comments','release','sdk'],guide]]
const docs=order.flatMap(([group,names,path])=>names.map(name=>{
  const source=readFileSync(path(name),'utf8').replace(/\]\(\/guide\/([a-z]+)\.md\)/g,'](/docs/$1)').replace(/(?<![\w(\[])\/guide\/([a-z]+)\.md/g,'[/docs/$1](/docs/$1)')
  const [,title]=/^# (.+)$/m.exec(source), description=source.split('\n').slice(1).find(line=>line.trim()&&!/^[#|`>-]/.test(line)).replace(/[*`]|\[([^\]]+)\]\([^)]*\)/g,'$1')
  return {group,name,source,title,description}
}))
const unlisted=readdirSync('public/guide').filter(file=>!docs.some(doc=>doc.name+'.md'===file))
if(unlisted.length) throw Error('文档目录缺少 '+unlisted)
const index='# 墨流文档\n\n墨流是人和 AI 助手一起做网页、文档和白板的工具。\n\n'+order.map(([group])=>'## '+group+'\n\n'+
  docs.filter(doc=>doc.group===group).map(doc=>'- ['+doc.title+'](/docs/'+doc.name+')：'+doc.description).join('\n')).join('\n\n')+
  '\n\n助手请先读 [/llms.txt](/llms.txt)。HTTP 接口见 [/openapi.json](/openapi.json)。\n'
const css=`:root{color-scheme:light dark;--ink:light-dark(#1c1d20,#e8e8ea);--sub:light-dark(#5d6068,#a3a6ae);--line:light-dark(#e3e4e7,#34363b);--wash:light-dark(#f5f6f7,#212327);--link:light-dark(#2456a6,#8db4f0)}
*{box-sizing:border-box}body{margin:0;background:light-dark(#fff,#17181b);color:var(--ink);font:16px/1.75 "Hanken Grotesk",system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
a{color:var(--link);text-underline-offset:3px}header{display:flex;gap:20px;align-items:center;padding:14px clamp(18px,4vw,40px);border-bottom:1px solid var(--line)}header a{color:inherit;text-decoration:none}header a:first-child{display:flex;gap:9px;align-items:center;font-weight:650;margin-right:auto}
.page{display:grid;grid-template-columns:200px minmax(0,44rem);gap:clamp(28px,6vw,80px);padding:36px clamp(18px,4vw,40px) 80px;max-width:1080px;margin:auto}nav b{display:block;margin:18px 0 6px;color:var(--sub);font-size:13px;font-weight:500}nav b:first-child{margin-top:4px}nav a{display:block;padding:5px 10px;margin-left:-10px;border-radius:7px;color:inherit;text-decoration:none;font-size:15px}nav a:hover,nav [aria-current]{background:var(--wash)}nav [aria-current]{font-weight:600}
h1{font-size:2rem;line-height:1.3;margin:0 0 1.2rem}h2{font-size:1.3rem;margin:2.6rem 0 .8rem}pre{background:var(--wash);border-radius:10px;padding:14px 16px;overflow:auto;font-size:14px;line-height:1.6}code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9em}:not(pre)>code{background:var(--wash);border-radius:5px;padding:2px 5px;overflow-wrap:anywhere}
.table{overflow-x:auto}table{border-collapse:collapse;min-width:100%;font-size:15px}td,th{border-bottom:1px solid var(--line);padding:9px 14px 9px 0;text-align:left;vertical-align:top}th{color:var(--sub);font-weight:500}li{margin:.3em 0}footer{border-top:1px solid var(--line);padding:20px clamp(18px,4vw,40px) 40px;color:var(--sub);font-size:14px;display:flex;flex-wrap:wrap;gap:6px 20px}footer a{color:inherit}
@media(max-width:720px){.page{display:block;padding-top:22px}nav{display:flex;gap:4px;overflow-x:auto;margin:0 -18px 26px;padding:0 18px}nav b{display:none}nav a{white-space:nowrap;margin:0}h1{font-size:1.65rem}}`
const html=({name,title,description,source})=>`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · Inkflow 墨流</title><meta name="description" content="${escape(description)}"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">
<link rel="icon" type="image/svg+xml" href="/inkflow.svg"><link rel="alternate" type="text/markdown" href="/docs/${name}.md"><link rel="alternate" type="text/plain" href="/llms.txt"><link rel="ai-catalog" href="/.well-known/ai-catalog.json">
<script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@type':'TechArticle',headline:title,description,inLanguage:'zh-CN',about:{'@type':'WebApplication',name:'Inkflow 墨流'}}).replaceAll('<','\\u003c')}</script>
<style>${css}</style></head><body>
<header><a href="/"><img src="/inkflow.svg" alt="" width="26" height="26">墨流</a><a href="/docs">文档</a><a href="https://github.com/taosu0216/Inkflow">GitHub</a></header>
<div class="page"><nav aria-label="文档目录">${order.map(([group])=>'<b>'+group+'</b>'+docs.filter(doc=>doc.group===group).map(doc=>`<a href="/docs/${doc.name}"${doc.name===name?' aria-current="page"':''}>${escape(doc.title)}</a>`).join('')).join('')}</nav>
<main>${marked.parse(source).replaceAll('<table>','<div class="table"><table>').replaceAll('</table>','</table></div>')}</main></div>
<footer><a href="/llms.txt">llms.txt</a><a href="/openapi.json">OpenAPI</a><a href="/.well-known/ai-catalog.json">AI 入口清单</a><a href="/docs/agents">MCP 与命令行</a><a href="/docs/pricing">费用与限制</a></footer>
</body></html>
`
for(const doc of [...docs,{name:'index',title:'墨流文档',description:'连接 AI 助手、写法说明、接口和容量限制。',source:index}]) {
  put('public/docs/'+doc.name+'.html',html(doc))
  put('public/docs/'+doc.name+'.md',doc.source)
}
