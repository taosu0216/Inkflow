import type { Project } from '../src/domain'

function ballot(collection: string, question: string, options: string[]) {
  return `<section id="ballot" hidden>
  <h2>${question}</h2>
  <p></p>
  <div class="votes"></div>
  <footer>
    <span role="status"></span>
    <button hidden>撤票</button>
    <button>刷新票数</button>
  </footer>
</section>
<style>
#ballot{margin:22px 0 8px;padding:16px;border-radius:14px;background:#edf4eb;color:#143e42;overflow-wrap:anywhere;font:14px/1.5 system-ui,sans-serif}
#ballot h2{margin:0;font-size:18px}
#ballot p,#ballot footer{font-size:13px;color:#46635b}
#ballot p{margin:5px 0}
#ballot footer{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
#ballot button{font:inherit;font-weight:600;color:inherit;cursor:pointer;background:none;border:none;padding:8px 4px}
#ballot button:disabled{cursor:default}
#ballot [role=status]{margin-right:auto}
#ballot .votes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:16px 0 6px}
#ballot .votes button{border:1px solid #c6d1c8;background:#ffffff;padding:12px 4px;border-radius:10px}
#ballot .votes button[aria-pressed=true]{background:#125951;color:white}
#ballot .votes button:hover{border-color:#125951}
#ballot .votes span{display:block;font-weight:400;margin-top:4px;font-size:13px}
@media(max-width:450px){
  #ballot .votes{grid-template-columns:1fr}
  #ballot .votes button{display:flex;align-items:center;justify-content:space-between;padding:12px}
  #ballot .votes span{margin:0}
}
</style>
<script>
(()=>{
  if (!window.inkflow?.data) return
  const {data, demo} = window.inkflow
  const collection = ${JSON.stringify(collection)}
  const options = ${JSON.stringify(options)}
  const panel = document.getElementById('ballot')
  const status = panel.querySelector('[role=status]')
  const [undo, refresh] = panel.querySelectorAll('button')
  panel.querySelector('p').textContent = demo
    ? '试投不计入结果。发布后，读者可以投票。'
    : '选择会公开保存。可用同一浏览器改选或撤票。'
  const buttons = options.map(name=>{
    const button = document.createElement('button')
    button.append(name, document.createElement('span'))
    button.onclick = ()=>update(name)
    panel.querySelector('.votes').append(button)
    return button
  })
  let mine, busy = false, pending = false
  async function update(pick){
    if (busy) {pending = true; return}
    busy = true
    const controls = [...buttons,undo,refresh]
    controls.forEach(button=>button.disabled=true)
    status.textContent = pick === undefined ? '读取票数…' : '保存中…'
    try {
      let rows
      if (pick === undefined) rows = await data.list(collection)
      else if (pick === null) rows = await data.remove(collection,'choice',mine.version)
      else rows = await data.put(collection,'choice',{pick},mine?.version ?? 0)
      const votes = rows.filter(row=>row.key === 'choice')
      mine = votes.find(row=>row.mine)
      let total = 0
      buttons.forEach((button,i)=>{
        const selected = mine?.value?.pick === options[i]
        const count = votes.filter(row=>row.value?.pick === options[i]).length
        button.setAttribute('aria-pressed',selected)
        button.querySelector('span').textContent = (selected?'✓ ':'')+count+' 票'
        total += count
      })
      undo.hidden = !mine
      status.textContent = (demo?'试投 ':'共 ')+total+' 票'
    } catch (error) {
      status.textContent = error.code === 'conflict' ? '选择有变化，请刷新票数' : '请刷新票数后重试'
    } finally {
      busy = false
      controls.forEach(button=>button.disabled=button.getAttribute('aria-pressed')==='true')
      if (pending) {pending = false; update()}
    }
  }
  undo.onclick = ()=>update(null)
  refresh.onclick = ()=>update()
  panel.hidden = false
  const stop = data.subscribe(collection,()=>update())
  addEventListener('pagehide', stop, {once:true})
  update()
})()
</script>`
}

const releases = `<section id="releases">
  <div aria-live="polite"></div>
  <button>刷新版本</button>
</section>
<style>
#releases{padding:14px 16px 8px;border-radius:14px;background:#f3f3fa;color:#2d3158}
#releases div{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px}
#releases p{margin:0;border-radius:8px;padding:10px;background:white;font:600 15px/1.5 system-ui}
#releases span{display:block;margin-top:4px;color:#635f83;font:14px/1.5 ui-monospace,monospace}
#releases button{padding:10px 0 4px;border:none;color:inherit;background:none;cursor:pointer;font:600 14px/1.5 system-ui}
</style>
<script>
(()=>{
  const panel = document.getElementById('releases')
  const refresh = panel.querySelector('button')
  const packages = ['react','hono','vite']
  async function load(){
    refresh.disabled = true
    refresh.textContent = '查询中…'
    panel.querySelector('div').replaceChildren()
    await Promise.all(packages.map(async name=>{
      const label = document.createElement('p')
      const version = document.createElement('span')
      label.append(name,version)
      panel.querySelector('div').append(label)
      version.textContent = '读取中…'
      try {
        const result = await window.inkflow.call('registry.release',{package:name})
        version.textContent = result.version
      } catch {
        version.textContent = '查询失败'
      }
    }))
    refresh.disabled = false
    refresh.textContent = '刷新版本'
  }
  refresh.onclick = load
  load()
})()
</script>`

const itinerary = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>镰仓一日漫游</title>
<style>
*{box-sizing:border-box}
:root{--green:#13594e;--red:#bd482b;--paper:#ffffff;--line:#e0e6e3}
body{margin:0;color:#153e3c;background:var(--paper);font:15px/1.55 "PingFang SC","Microsoft Yahei",sans-serif;-webkit-font-smoothing:antialiased}
header{position:relative;overflow:hidden;background:#a7d7cd;height:clamp(259px,28vw,492px)}
header svg{position:absolute;right:0;bottom:0;width:100%;height:100%}
h1,h2,p{margin:0}
.title{position:absolute;top:12%;left:max(7%,(100vw - 1170px)/2)}
h1{font:700 clamp(32px,4.55vw,75px)/1.35 "Songti SC","Noto Serif CJK SC",serif;letter-spacing:.05em;margin:7px 0}
.title small{display:flex;align-items:center;gap:14px;font:bold 11px/1.3 "Avenir Next",sans-serif;letter-spacing:.25em}
.title small:before{content:'';width:30px;height:2px;background:#c95431}
.title p{font:italic clamp(17px,1.5vw,26px) Georgia,serif;letter-spacing:.035em}
main{max-width:1170px;width:86%;padding:32px 0 95px;margin:auto;display:grid;grid-template-columns:minmax(0,1fr) minmax(335px,35%);gap:22px clamp(40px,6vw,98px);align-items:start}
nav,.step,.info,li,.prefs,.cost{display:flex;align-items:center}
nav{gap:clamp(10px,1.6vw,25px);border-bottom:1px solid var(--line)}
button,input{font:inherit;color:inherit;cursor:pointer;background:transparent;border:none;-webkit-tap-highlight-color:transparent}
button{transition:background-color .16s,color .16s}
button:focus-visible,input:focus-visible{outline:2px solid var(--green);outline-offset:3px}
nav button{display:flex;align-items:center;gap:9px;padding:10px 8px 15px;font-weight:600;font-size:16px;color:#61766c;position:relative}
nav button i{font:italic 17px Georgia,serif}
nav button[aria-pressed=true],nav button:hover{color:var(--green)}
nav button[aria-pressed=true] i{color:var(--red)}
nav button[aria-pressed=true]:after{content:'';height:3px;border-radius:2px 2px 0 0;background:var(--green);position:absolute;inset:auto 0 -1px}
.ticket{grid-column:2;grid-row:1/3;background:#f3f7f5;border:1px solid #dfe8e4;border-radius:14px;overflow:hidden}
.prefs{gap:20px;padding:19px 26px;justify-content:space-between}
label,.prefs span,li p,.cost span,.info span{font-size:13px;color:#546960}
input{display:block;padding:0;height:34px;font-weight:600;color:#143e42;font-size:18px}
.step{gap:14px;height:34px}
.step strong{font-size:17px;font-family:"Avenir Next",sans-serif;font-variant-numeric:tabular-nums}
.step button{background:var(--paper);border:1px solid #cfdad5;border-radius:50%;width:30px;height:30px;font-size:20px;line-height:1;padding:0}
.step button:disabled{opacity:.4;cursor:default}
.step button:not(:disabled):hover{background:#175e53;color:white}
.cost{position:relative;padding:17px 26px;justify-content:space-between;border-top:1px dashed #c0ccc7}
.cost:before,.cost:after{content:'';position:absolute;width:18px;height:18px;top:-10px;background:var(--paper);border:1px solid #dfe8e4;border-radius:50%}
.cost:before{left:-11px}.cost:after{right:-11px}
output{font:700 30px/36px Georgia,serif;color:var(--red);font-variant-numeric:lining-nums}
.trip{grid-column:1;grid-row:2/5}
.info{justify-content:space-between;margin:5px 0 9px}
h2{font:700 22px/1.35 "Songti SC",serif;letter-spacing:.04em}
ol{list-style:none;padding:0;margin:0}
li{position:relative;gap:18px;padding:17px 4px 17px 0}
li+li{border-top:1px dashed var(--line)}
time{font:600 17px/24px "Avenir Next",sans-serif;align-self:flex-start;font-variant-numeric:tabular-nums;min-width:53px}
li b{font-size:16px}
li p{margin-top:3px;font-size:14px}
li:before{content:'';position:absolute;left:68px;top:25px;width:8px;height:8px;background:#d86440;border-radius:50%}
li:not(:last-child):after{content:'';position:absolute;left:71px;top:40px;bottom:-18px;border-left:1px solid #e0be9a}
li div{padding-left:21px}
li em{margin-left:auto;font-style:normal;white-space:nowrap;font-variant-numeric:tabular-nums}
li button{height:30px;width:30px;position:relative;display:grid;place-items:center;padding:0;flex:none}
li button:before{content:'';width:17px;height:17px;border-radius:50%;border:1px solid #85a79c}
li button[aria-pressed=true]:before{background:var(--green);border-color:var(--green)}
li button[aria-pressed=true]:after{content:'';position:absolute;left:50%;top:50%;transform:translate(-50%,-62%) rotate(45deg);width:4px;height:8px;border:solid #fffdf6;border-width:0 1.5px 1.5px 0}
li.off :is(b,p,em,time){color:#83928a;text-decoration:line-through}li.off:before{background:#b7b8ac}
main #ballot{grid-column:2;grid-row:3;margin:0;background:transparent;padding:6px 2px}
main #ballot h2{font-size:20px}
main #ballot .votes{margin:14px 0 8px}
main #ballot .votes button{background:transparent;border-color:#c1d0c6}
main #ballot .votes button:hover{background:#e6ede1}
main #ballot .votes button[aria-pressed=true]{background:var(--green)}
main #ballot footer{gap:12px}
@media(prefers-reduced-motion:no-preference){
 .train{animation:arrive 1.9s cubic-bezier(.16,.76,.16,1) both}
 .sail{animation:sail 12s ease-in-out alternate infinite}
 @keyframes arrive{from{transform:translateX(67px)}to{transform:translateX(0)}}
 @keyframes sail{from{transform:translateX(-8px)}to{transform:translateX(9px)}}
}
@media(max-width:980px){
 main{width:91%;gap:19px 30px;grid-template-columns:minmax(0,1fr) 300px}
 nav button{font-size:15px;padding-inline:6px;gap:6px}
 li{gap:11px}li div{padding-left:16px}li:before{left:60px}li:not(:last-child):after{left:63px}
 .title{top:14%;left:5%}.prefs,.cost{padding-inline:19px}
}
@media(max-width:800px){
 header{height:clamp(220px,37vw,286px)}
 header svg{height:88%;mask-image:linear-gradient(transparent,#000 8%)}
 main{display:flex;flex-direction:column;align-items:stretch;gap:18px;max-width:630px;padding-top:14px}
 nav{justify-content:space-around;gap:0}nav button{justify-content:center;flex:1;padding:8px 0 12px}
 .ticket{display:flex;align-items:center;padding:13px 18px;gap:10px}
 .prefs{flex:1;padding:0;gap:10px;max-width:275px}.step{gap:9px}
 .cost{display:block;text-align:right;border:0;padding:0;margin-left:auto}
 .cost:before,.cost:after{display:none}
 output{font-size:23px;display:block}
 li{padding:12px 0}li:before{top:20px}li:not(:last-child):after{top:35px;bottom:-13px}
 h2{font-size:20px}
}
@media(max-width:560px){
 header{height:clamp(221px,57vw,278px)}header svg{height:80%}
 .title{top:11%;left:5%}.title p{font-size:15px}.title small{font-size:9px;gap:9px}
 h1{font-size:clamp(26px,6.9vw,36px);margin:5px 0}
 main{width:90%}
 nav button{font-size:14px;gap:5px}nav button i{font-size:14px}
 .ticket{padding:11px 13px}.step{gap:7px}
 .step button{width:28px;height:28px}input{font-size:16px}
 output{font-size:20px;line-height:34px}
 .prefs{max-width:200px}.cost span,label,.prefs span,.info span{font-size:12px}
 li{gap:9px}li div{padding-left:13px}time{font-size:14px;min-width:40px}
 li:before{left:47px}li:not(:last-child):after{left:50px}
 li b{font-size:15px}li p,li em{font-size:13px}li button{width:23px}
 .sun{transform:translate(46px,-4px)}.birds{display:none}
}
@media(max-width:360px){
 .ticket{flex-wrap:wrap}.cost{width:100%;display:flex;justify-content:space-between}
 .prefs{max-width:none;flex-basis:100%}.title{top:8%}
 .step{gap:11px}.info span{font-size:11px}
}
</style>
</head>
<body>
<header>
<svg viewBox="-160 0 920 270" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
<defs>
 <linearGradient id="sky" x2="0%" y2="100%"><stop stop-color="#a7d7cd"/><stop offset=".65" stop-color="#fcecc5"/></linearGradient>
 <linearGradient id="sea" x2="0%" y2="100%"><stop stop-color="#77bebb"/><stop offset="1" stop-color="#287779"/></linearGradient>
 <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
 <g id="grass">
  <path stroke="#629569" stroke-width="1.5" d="M0 0l-4-17M0 0l4-11M0 0l-8-9"/>
  <circle cx="-4" cy="-17" r="2.6" fill="#facb4f"/><circle cx="4" cy="-11" r="2" fill="#f4a83d"/>
  <circle cx="-8" cy="-9" r="2" fill="#ffe2a1"/>
 </g>
 <g id="pine" fill="#174b49">
  <path d="M0 8l1-32 2 32Z"/><path d="M0-42l-7 16h4l-8 12h5l-9 12h29l-9-12h5l-8-12h4Z"/>
 </g>
 <g id="train">
  <rect x="0" y="0" width="154" height="58" rx="6" fill="#114d43"/>
  <path d="M0 8H154V36H0Z" fill="#ffedc4"/>
  <path d="M0 39H154" stroke="#efb249" stroke-width="3"/>
  <path d="M5 11H29V33H5ZM34 11H44V33H34ZM47 11H57V33H47ZM62 11H89V33H62ZM94 11H121V33H94ZM126 11H136V33H126ZM139 11H149V33H139Z" fill="#173f41"/>
  <path fill="#477472" d="M6 12h17L6 27ZM63 12h23L63 31ZM95 12h23L95 31ZM48 12h8v11Z"/>
  <path fill="#f7d78a" d="M24 26h3v5h-3ZM66 28h20v3H66ZM97 28h20v3H97Z"/>
  <path d="M32 8V55H59V8M124 8V55H151V8" fill="none" stroke="#163e3c"/>
  <path d="M-1 5Q-1-3 7-3H148Q155-3 155 5Z" fill="#294944"/>
  <path d="M26-3V-8H66V-3M82-3V-8H122V-3" fill="#61716a"/>
  <path d="M22 58h21m66 0h20" stroke="#132f31" stroke-width="9"/>
 </g>
</defs>
<rect x="-160" width="920" height="270" fill="url(#sky)"/>
<circle class="sun" cx="558" cy="79" r="48" fill="#f87849"/>
<g fill="#fff5d7">
 <path d="M296 68q18-11 41-8q28-16 48-3q25 0 60 11ZM612 42q26-9 41-4q26-22 63-5q27 0 44 9Z"/>
 <path d="M380 97q38-10 92-5h24l48 5Z"/>
</g>
<path fill="#bfd0b6" d="M-160 141L-104 146-22 131 16 141 80 149 155 130 204 138 251 132 286 144 349 139 386 157 416 178H-160Z"/>
<path d="M230 166Q355 151 440 86L474 83Q551 143 724 164Z" fill="#668f91"/>
<path d="M397 115L440 86 474 83 520 113 480 101 485 110 458 97 445 114 445 100Z" fill="#fff8dc"/>
<path d="M170 167L301 140 349 153 416 136 515 154 622 123 760 151V182H170Z" fill="#4f8381"/>
<path d="M-160 166H760V270H-160Z" fill="url(#sea)"/>
<path d="M-160 137L-105 142-67 131-22 142 5 141 40 145 73 144 98 149 115 143 167 161 251 170H-160Z" fill="#2b6961"/>
<path d="M-160 149Q-71 140 21 162Q101 163 153 188H-160Z" fill="#174b49"/>
<g stroke="#fff3cc" fill="none" stroke-width="2">
 <path d="M-160 200h136m-64 6h141m-169 10h95m-114 8h152m-96 11h125m-57 8h72m79-50h89" stroke-width="1.2"/>
 <path d="M170 180h180m11-5h63m-165 21h120m-207 8h116m-40 11h58m-236 8h134m-195-19h133m-65 34h160m-216 12h81m148-63h-63m188 1h68"/>
 <path d="M483 169h138m-116 5h89m-60 5h75m-114 5h83m-69 6h61"/>
</g>
<g class="sail"><g fill="#fff7dd"><path d="M287 200h-18l18-29ZM290 182v18h9Z"/></g>
<path d="M266 203h35l-7 5h-22Z" fill="#c8593a"/></g>
<path d="M611 170Q661 157 699 122L760 97V172Z" fill="#29625b"/>
<use href="#pine" x="703" y="125"/><use href="#pine" x="728" y="113"/><use href="#pine" x="679" y="145"/>
<g fill="none" stroke="#284b46" stroke-width="2">
 <path class="birds" d="M363 33q8-4 15 5q3-10 13-11M394 47q6-2 11 5q3-7 10-8M320 44q4-2 9 3q2-5 8-7"/>
 <path d="M640 74v126M620 87h40M446 129Q522 150 640 86Q690 105 760 85M628 87v-6m23 6v-6M647 91Q727 140 760 106"/>
</g>
<g transform="translate(383 161) rotate(-6)">
 <g class="train">
 <path d="M73-9l21-18 20 12-9 6M86-27h17" fill="none" stroke="#284b46" stroke-width="2"/>
 <use href="#train"/><use href="#train" x="158"/><use href="#train" x="316"/>
 <path d="M4 0Q-22 4-24 15L-25 50Q-19 59 3 58Z" fill="#266854"/>
 <path d="M2 8Q-20 9-23 16L-24 38L2 36Z" fill="#ffeac1"/>
 <path d="M-20 17L-13 14V32L-21 33ZM-11 13L-1 11V32L-11 32Z" fill="#214848"/>
 <path d="M-24 41L3 39" stroke="#f9ae42" stroke-width="2"/>
 <circle cx="-19" cy="46" r="2.6" fill="#fff4b7"/><circle cx="-5" cy="46" r="2.6" fill="#fff4b7"/>
 </g>
</g>
<path d="M0 269L760 183V270H0Z" fill="#245848"/>
<path d="M152 250L760 183" fill="none" stroke="#163938" stroke-width="6"/>
<path d="M-160 232L-107 226-64 240-23 228 0 246 52 252 144 231 192 244 283 223 351 242 510 215 531 224 667 178 704 188 760 166V270H-160Z" fill="#528354"/>
<path d="M-160 222Q-92 263-58 240Q-12 223 0 256Q124 230 131 257Q198 240 240 253Q370 201 435 251Q575 192 641 227Q698 177 760 207V270H-160Z" fill="#174c42"/>
<path d="M-160 228Q-112 243-87 253M0 254Q85 237 139 259M407 250Q469 222 523 225M610 213Q689 185 760 198M189 249Q214 232 264 232" fill="none" stroke="#f2b539" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 12"/>
<g>
 <use href="#grass" x="-70" y="254"/><use href="#grass" x="-56" y="247"/><use href="#grass" x="13" y="269"/>
 <use href="#grass" x="127" y="258"/><use href="#grass" x="211" y="254"/><use href="#grass" x="225" y="248"/>
 <use href="#grass" x="245" y="265"/><use href="#grass" x="321" y="252"/><use href="#grass" x="338" y="249"/>
 <use href="#grass" x="495" y="240"/><use href="#grass" x="525" y="234"/><use href="#grass" x="570" y="255"/>
 <use href="#grass" x="613" y="224"/><use href="#grass" x="634" y="226"/><use href="#grass" x="701" y="214"/>
 <use href="#grass" x="681" y="217"/><use href="#grass" x="717" y="244"/><use href="#grass" x="748" y="238"/>
</g>
<rect x="-160" width="920" height="270" filter="url(#paper)" opacity=".15" style="mix-blend-mode:multiply"/>
</svg>
<div class="title"><small>WEEKEND TRIPS　/　01</small><h1>镰仓一日漫游</h1><p>Kamakura, Japan</p></div>
</header>
<main>
<nav aria-label="路线"><button><i aria-hidden="true">01</i>海岸电车</button><button><i aria-hidden="true">02</i>古寺巡游</button><button><i aria-hidden="true">03</i>街巷寻味</button></nav>
<section class="ticket" aria-label="行程预算"><div class="prefs">
<label>出发时间<input type="time" value="09:00" required></label>
<div><span>同行人数</span><div class="step"><button aria-label="减少人数">−</button><strong>2</strong><button aria-label="增加人数">+</button></div></div>
</div>
<div class="cost"><span>总预算 · 日元</span><output aria-live="polite"></output></div>
</section>
<section class="trip">
<div class="info"><h2>今日行程</h2><span>勾选站点调整预算 · 单人参考价</span></div>
<ol></ol>
</section>
${ballot('routes', '你想走哪条路线？', ['海岸电车', '古寺巡游', '街巷寻味'])}
</main>
<script>
const routes = [
  [['镰仓站', '买一日券，乘江之电', 800], ['长谷寺', '看庭院和远处的海湾', 400], ['七里滨', '海边午餐，尝尝吻仔鱼饭', 1200], ['江之岛', '灯塔看日落，喝杯柚子茶', 600]],
  [['北镰仓站', '买车票，步行去圆觉寺', 500], ['圆觉寺', '看看山门与庭院', 500], ['建长寺', '散步，吃一碗荞麦面', 1200], ['鹤冈八幡宫', '逛参道，买个御守', 400]],
  [['小町通', '挑一份烤团子', 350], ['御成通', '逛旧书店，喝手冲咖啡', 700], ['由比滨', '鱼市午餐', 1600], ['长谷站', '买盒和果子带回家', 850]]
]
const tabs = document.querySelectorAll('nav button')
const [less, more] = document.querySelectorAll('.step button')
const start = document.querySelector('input')
const selected = routes.map(list=>list.map(()=>true))
let people = 2, route = 0
function draw(){
  tabs.forEach((tab,i)=>tab.setAttribute('aria-pressed',i===route))
  less.disabled = people <= 1
  more.disabled = people >= 8
  document.querySelector('strong').textContent = people
  const list = routes[route]
  const total = list.reduce((sum,stop,i)=>sum+(selected[route][i]?stop[2]:0),0) * people
  document.querySelector('output').textContent = '¥'+total.toLocaleString('en-US')
  const [h,m] = (start.value || '09:00').split(':')
  let active = 0
  document.querySelector('ol').innerHTML = list.map(([name,note,cost],i)=>{
    const picked = selected[route][i]
    const hour = Number(h) + active * 2
    if (picked) active++
    const time = String(hour%24).padStart(2,'0')+':'+m
    return '<li class="'+(picked?'':'off')+'"><time>'+(picked?time:'—')+'</time><div><b>'+(picked && hour>=24?'次日 · ':'')+name+'</b><p>'+note+'</p></div><em>¥'+cost+'</em><button aria-label="选择'+name+'" aria-pressed="'+picked+'"></button></li>'
  }).join('')
  document.querySelectorAll('li button').forEach((button,i)=>button.onclick=()=>{
    selected[route][i] = !selected[route][i]
    draw()
    document.querySelectorAll('li button')[i].focus({preventScroll:true})
  })
}
tabs.forEach((tab,i)=>tab.onclick=()=>{route=i;draw()})
less.onclick=()=>{people--;draw()}
more.onclick=()=>{people++;draw()}
start.oninput=draw
start.onblur=()=>{if(!start.value)start.value='09:00'}
draw()
</script>
</body>
</html>`

const coffee: Project = {
  title: '手冲咖啡配方',
  kind: 'react',
  files: {
    'main.tsx': `import React, { useState } from 'react'
import Pour from './Pour'

export default function App() {
  const [grams, setGrams] = useState(20)
  const [ratio, setRatio] = useState(15)
  const water = grams * ratio
  const bloom = grams * 2
  const middle = Math.round(water * 0.6)

  return <main>
    <header>
      <small>BREW LOG &nbsp; / &nbsp; V60</small>
      <h1>手冲咖啡配方</h1>
      <p>用水总量</p>
      <output>{water} <span>克</span></output>
      <svg viewBox="0 0 160 170" aria-hidden="true">
        <path fill="#ae623a" d="M45 75H115L140 147Q145 161 127 161H33Q15 161 20 147Z" />
        <path stroke="#f9deab" fill="none" strokeWidth="5" d="M116 87Q170 82 140 127L135 131"/>
        <path fill="#f9deab" d="M6 16H154L103 80H57Z"/>
        <path stroke="#bf7749" strokeWidth="3" d="M23 24L60 70M48 24L69 70M80 24V70M112 24L91 70M137 24L100 70"/>
        <rect x="29" y="78" width="102" height="7" rx="3" fill="#fff1d3" />
        <path fill="#4c281c" d="M39 116Q54 105 80 116T121 116L132 146Q135 154 126 154H33Q25 154 28 146Z" />
      </svg>
    </header>
    <label>咖啡粉 <b>{grams} 克</b></label>
    <input aria-label="咖啡粉克数" type="range" min="10" max="40"
      value={grams} onChange={e=>setGrams(Number(e.target.value))}/>
    <label>粉水比</label>
    <nav>{[14,15,16,17].map(value=>
      <button key={value} aria-pressed={ratio===value} onClick={()=>setRatio(value)}>
        1 : {value}
      </button>
    )}</nav>
    <h2>分段注水</h2>
    <Pour time="00:00" title="闷蒸" grams={bloom}/>
    <Pour time="00:30" title="绕圈注水" grams={middle-bloom}/>
    <Pour time="01:20" title="中心注水" grams={water-middle}/>
  </main>
}`,
    'Pour.tsx': `import React from 'react'

type Step = { time: string; title: string; grams: number }

export default function Pour({ time, title, grams }: Step) {
  return <section>
    <time>{time}</time>
    {title}
    <b>{grams} 克</b>
  </section>
}`,
    'styles.css': `body { margin:0; color:#42291c; background:#fff8eb; font:16px system-ui }
main { max-width:540px; margin:auto; padding:clamp(16px,6%,44px) }
header { position:relative; color:#fff2d8; background:#643920; border-radius:18px; padding:6% }
small { letter-spacing:.2em; font-size:11px }
h1 { margin:5px 0 24px; font-size:clamp(21px,6vw,32px) }
p { margin:0; font-size:14px }
output { font:italic bold 44px Georgia }
span { font-size:18px }
svg { width:34%; position:absolute; right:6%; bottom:12% }
label,section { display:flex; margin-top:22px; align-items:center }
b { margin-left:auto }
input { margin:10px 0 0; width:100%; accent-color:#98562b }
nav { display:flex; gap:8px; margin-top:12px }
button { flex:1; border-radius:10px; border:1px solid #d6bda7; background:none; font:inherit; padding:10px 0; color:inherit; cursor:pointer }
button[aria-pressed=true] { background:#643920; border-color:#643920; color:#fff8eb }
h2 { font-size:18px; margin:30px 0 8px }
section { border-top:1px solid #e6d4c1; margin:0; padding:14px 0 }
time { margin-right:22px; color:#98562b; font-variant-numeric:tabular-nums }`,
  },
}

const review: Project = {
  title: '版本看板 · 团队评审',
  kind: 'markdown',
  files: {
    'index.md': `# 版本看板怎么改？

Inkflow 下个版本只做一项改进。请回想上次评审，选出最能帮你决定是否升级的功能。

## 三个工具的公开版本

这里显示 npm 软件包目录公布的版本。查询只读，不会改动项目。项目实际使用的版本可能不同。

\`\`\`inkflow
releases.html
\`\`\`

## 三个候选方案

- **保存评审快照** · 保留会上看到的版本号，方便日后核对。
- **标出版本变化** · 对照项目使用的版本，标出哪些工具有更新。
- **生成测试清单** · 按升级范围列出要复测的操作，例如发布页面、提交投票。

\`\`\`inkflow
ballot.html
\`\`\`

票数帮助团队了解偏好。更换设备可以重复投票，结果仅供参考。

## 怎样判断改进有效？

请一位没参会的同事试读，看这份看板能否回答两个问题。哪个工具值得检查？下一步要做什么？`,
    'releases.html': releases,
    'ballot.html': ballot('priorities', '你最希望先做哪一项？', ['保存评审快照', '标出版本变化', '生成测试清单']),
    'inkflow.json': JSON.stringify({
      collections: { priorities: 'public' },
      connections: ['registry.release'],
    }, null, 2),
  },
}

const checklist: Project = {
  title: '周末出行清单',
  kind: 'markdown',
  files: {
    'index.md': `# 周末去海边

> 集合时间是周六上午 9 点，地点是车站东口。下雨就去逛旧书店。

## 行李清单

- [x] 交通卡、零钱、证件
- [x] 相机、备用电池
- [ ] 防晒霜、帽子、折叠伞
- [ ] 水壶、野餐垫

## 两种行程

| 时间 | 晴天 | 雨天 |
| --- | --- | --- |
| 09:00 | 海岸电车 | 旧书街 |
| 11:00 | 海边散步 | 咖啡馆 |
| 13:00 | 鱼市午餐 | 荞麦面馆 |
| 15:00 | 灯塔观景 | 版画展 |

## 出发前

1. 确认天气，选好路线。
2. 保存返程时刻表。
3. 带上 **当天的车票**。`,
  },
}

export const templates: Project[] = [
  {
    title: '镰仓一日漫游',
    kind: 'html',
    files: {
      'index.html': itinerary,
      'inkflow.json': JSON.stringify({
        collections: { routes: 'public' },
      }, null, 2),
    },
  },
  review,
  coffee,
  checklist,
  {
    title: '空白网页',
    kind: 'html',
    files: {
      'index.html': `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>我的网页</title>
  <style>
    body { font:16px system-ui; padding:2rem; }
  </style>
</head>
<body>
  <h1>我的网页</h1>
</body>
</html>`,
    },
  },
]
