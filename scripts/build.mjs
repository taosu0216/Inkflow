import {build,transform} from 'esbuild'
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
// The PDF reader asks for these by name, so they keep their names and are served from this site.
const pdf=dirname(require.resolve('pdfjs-dist/package.json'))
for(const [from,to] of [['cmaps','cmaps'],['standard_fonts','fonts'],['wasm','wasm'],['iccs','iccs']]) {
  // quickjs runs scripts inside a PDF, which the viewer never does.
  for(const file of readdirSync(pdf+'/'+from)) if(!/quickjs/i.test(file)) put('public/pdfjs/'+to+'/'+file,readFileSync(pdf+'/'+from+'/'+file))
}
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
const order=[['开始',['start','agents','pricing','privacy'],site],['写法和接口',['document','board','page','bundle','data','comments','release','sdk'],guide]]
const docs=order.flatMap(([group,names,path])=>names.map(name=>{
  const source=readFileSync(path(name),'utf8').replace(/\]\(\/guide\/([a-z]+)\.md\)/g,'](/docs/$1)').replace(/(?<![\w(\[])\/guide\/([a-z]+)\.md/g,'[/docs/$1](/docs/$1)')
  const [,title]=/^# (.+)$/m.exec(source), description=source.split('\n').slice(1).find(line=>line.trim()&&!/^[#|`>-]/.test(line)).replace(/[*`]|\[([^\]]+)\]\([^)]*\)/g,'$1')
  return {group,name,source,title,description}
}))
const unlisted=readdirSync('public/guide').filter(file=>!docs.some(doc=>doc.name+'.md'===file))
if(unlisted.length) throw Error('文档目录缺少 '+unlisted)
const index='# inkFlow 文档\n\ninkFlow 是人和 AI 助手一起做网页、文档和白板的工具。\n\n'+order.map(([group])=>'## '+group+'\n\n'+
  docs.filter(doc=>doc.group===group).map(doc=>'- ['+doc.title+'](/docs/'+doc.name+')：'+doc.description).join('\n')).join('\n\n')+
  '\n\n助手请先读 [/llms.txt](/llms.txt)。HTTP 接口见 [/openapi.json](/openapi.json)。\n'
// The page's script and layout are written as normal files. The script is served next to the pages, the layout goes into each one.
const compact=async(file,loader,target='es2022')=>(await transform(readFileSync('web/shell/'+file,'utf8'),{loader,minify:true,target,legalComments:'none'})).code.trim()
const css=await compact('docs.css','css')
// The front page. The server sends its markup and its layout in the first response.
const {home}=await import('../web/shell/home/markup.mjs')
// Each file is asked for by its content, so a browser keeps it for good and still sees a new one at once.
const stamped=text=>text.replace(/\/home\/[\w/-]+\.(?:woff2|webp|svg)/g,path=>path+'?v='+createHash('sha256').update(readFileSync('public'+path)).digest('hex').slice(0,8))
put('src/mcp/home.generated.json',JSON.stringify({html:stamped(home()),fonts:['display','heading'].map(name=>stamped('/home/fonts/'+name+'.woff2')),css:stamped(await compact('home/entries.css','css')+await compact('home/home.css','css')+await compact('home/ade.css','css')+await compact('home/phone.css','css',['safari15.4','chrome108']))}))
put('public/docs/page.js','{'+await compact('docs.js','js')+'}\n')

/** Give the headings addresses and list them for the outline. */
function article(source) {
  const outline=[], used=new Set()
  const body=marked.parse(source).replaceAll('<table>','<div class="table"><table>').replaceAll('</table>','</table></div>').replace(/<h([23])>(.*?)<\/h\1>/g,(_,level,inner)=>{
    const text=inner.replace(/<[^>]+>/g,'')
    let id=text.replace(/&[^;]+;/g,' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'')
    while(used.has(id)) id+='-'
    used.add(id)
    outline.push({level,id,text})
    return `<h${level} id="${id}">${inner}</h${level}>`
  })
  return {body,outline}
}
const front={name:'index',title:'inkFlow 文档',description:'连接 AI 助手、写法说明、接口和容量限制。',source:index}
const pages=[front,...docs], address=doc=>doc===front?'/docs':'/docs/'+doc.name
const html=(doc,number)=>{
  const {name,title,description,source}=doc, {body,outline}=article(source), next=pages[number+1]
  const before=number?{href:address(pages[number-1]),title:pages[number-1].title}:{href:'/',title:'inkFlow 首页'}
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escape(title)} · inkFlow</title><meta name="description" content="${escape(description)}"><meta property="og:title" content="${escape(title)} · inkFlow"><meta property="og:description" content="${escape(description)}"><meta property="og:type" content="article"><meta property="og:site_name" content="inkFlow"><meta property="og:locale" content="zh_CN"><meta property="og:url" content="${address(doc)}"><meta property="og:image" content="/og.jpg"><meta property="og:image:alt" content="inkFlow 首页"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)} · inkFlow"><meta name="twitter:description" content="${escape(description)}"><meta name="twitter:image" content="/og.jpg">
<link rel="canonical" href="${address(doc)}"><link rel="icon" type="image/svg+xml" href="/inkflow.svg"><link rel="alternate" type="text/markdown" href="/docs/${name}.md"><link rel="alternate" type="text/plain" href="/llms.txt"><link rel="ai-catalog" href="/.well-known/ai-catalog.json">
<script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@type':'TechArticle',headline:title+' · inkFlow',description,inLanguage:'zh-CN',url:address(doc),image:'/og.jpg',isPartOf:{'@type':'WebSite',name:'inkFlow',url:'/'},about:{'@type':'WebApplication',name:'inkFlow',url:'/'}}).replaceAll('<','\\u003c')}</script>
<style>${css}</style><script src="/docs/page.js" defer></script></head><body>
<div class="slot"><header class="top"><a href="/"><img src="/inkflow.svg" alt="" width="26" height="26">inkFlow</a><a href="/docs">文档</a><a href="https://github.com/taosu0216/Inkflow">GitHub</a></header></div>
<div class="page"><div class="side list"><nav aria-label="文档目录">${order.map(([group])=>'<b>'+group+'</b>'+docs.filter(item=>item.group===group).map(item=>`<a href="/docs/${item.name}"${item===doc?' aria-current="page"':''}>${escape(item.title)}</a>`).join('')).join('')}</nav></div>
<main>${body}
<section class="help" aria-labelledby="help"><div><h2 id="help">还没解决？</h2><p>写下你做了什么、看到了什么。也可以把这一页交给你的 agent。</p></div><span><a href="https://github.com/taosu0216/Inkflow/issues/new">到 GitHub 提问</a><a href="/docs/${name}.md">给 agent 看的版本</a></span></section>
<nav class="turn" aria-label="前后页面"><a rel="prev" href="${before.href}"><small>上一页</small>${escape(before.title)}</a>${next?`<a rel="next" href="${address(next)}"><small>下一页</small>${escape(next.title)}</a>`:''}</nav></main>
${outline.length?`<div class="side outline"><nav aria-label="本页内容"><b>本页内容</b>${outline.map(({level,id,text})=>`<a href="#${id}"${level==='3'?' class="sub"':''}>${text}</a>`).join('')}</nav></div>`:''}</div>
<footer><a href="/llms.txt">llms.txt</a><a href="/openapi.json">OpenAPI</a><a href="/.well-known/ai-catalog.json">AI 入口清单</a><a href="/docs/agents">MCP 与命令行</a><a href="/docs/pricing">费用与限制</a><a href="/docs/privacy">隐私政策</a></footer>
</body></html>
`
}
for(const [number,doc] of pages.entries()) {
  put('public/docs/'+doc.name+'.html',html(doc,number))
  put('public/docs/'+doc.name+'.md',doc.source)
}
