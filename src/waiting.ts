/**
 * What stands where a work will be until it is there. The first response of the server and the running page
 * draw the same shapes from this file, so one can take over from the other unseen.
 */
const themes = ['ink', 'paper', 'pine', 'night']
export type Look = string
/** `document night`, `board`, `html` or `start`. Anything else is drawn as a plain document. */
export const lookOf = (kind: string, theme = ''): Look => kind === 'document' ? 'document' + (themes.includes(theme) ? ' ' + theme : '') : kind === 'board' || kind === 'start' ? kind : 'html'

const bone = (width: string, height: number, more = '') => `<i style="width:${width};height:${height}px${more && ';' + more}"></i>`
const words = (...widths: string[]) => '<p>' + widths.map(width => `<i style="width:${width}"></i>`).join('') + '</p>'
const writing = () => '<div class="ink-wait-words"><h1><i></i></h1>' + words('98%', '94%', '96%', '58%') + words('96%', '99%', '93%', '41%') + words('97%', '92%', '98%', '70%') + words('94%', '98%', '95%', '52%') + '</div>'

/** `bar` adds the strip with the name, for when nothing else has drawn it. `open` is a work read by the public. */
export function outline(look: Look, { bar = false, open = false } = {}) {
  const [kind] = look.split(' ')
  const name = bar && kind !== 'start' ? '<div class="ink-wait-bar">' + bone('96px', 12) + '</div>' : ''
  const body = kind === 'board' ? '<div class="ink-wait-board"><i></i><i></i><i></i><i></i></div>'
    : kind === 'start' ? '<b class="ink-wait-title">开一张新的</b><div class="ink-wait-start"><div><i></i><i></i><i></i><i></i><i></i></div></div>'
    : kind === 'html' ? '<div class="ink-wait-page">' + bone('min(300px,60%)', 30) + '<div><i></i><i></i><i></i></div>' + words('98%', '94%', '66%') + words('96%', '90%', '52%') + '</div>'
    : writing()
  // Said by the style, so that a reader taking only the text of the page does not take this for its content.
  return { kind, theme: look.split(' ')[1] ?? '', open, html: name + body + '<span class="ink-wait-slow"><b></b></span>' }
}

const row = (width: string) => '<div>' + bone('16px', 16, 'flex:none') + bone(width, 11) + '</div>'
export const sideRows = '<i></i><div class="ink-wait-rows">' + ['46%', '58%', '64%', '40%', '55%'].map(row).join('') + '</div>'

/** The whole window in the first response: the list at the side and the work beside it. */
export function firstOutline(look: Look, side: boolean, open: boolean) {
  const { kind, theme, html } = outline(look, { bar: side, open })
  return `<div class="ink-wait-all" data-kind="${kind}" data-theme="${theme}">` +
    (side ? `<div class="ink-wait-side"><header><img src="/inkflow.svg" width="26" height="26" alt=""><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6d7076" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18M14 9l3 3-3 3"/></svg><b>inkFlow</b></header>${sideRows}</div>` : '') +
    `<div class="ink-wait" role="status" aria-label="正在打开" data-kind="${kind}" data-theme="${theme}"${open ? ' data-open' : ''}>${html}</div></div>`
}
/** Runs right behind it. A work opened before is drawn as what it was, and the list as wide as it was left. */
export const recall = `window.inkLooks=${JSON.stringify({ html: outline('html', { bar: true }).html, board: outline('board', { bar: true }).html })};(function(){try{var w=document.querySelector('.ink-wait-all'),m=localStorage.getItem('inkflow.sidebar')||(innerWidth>=1100?'open':'rail');` +
  `w.dataset.side=m;var id=location.pathname.split('/')[2],l=(JSON.parse(localStorage.getItem('inkflow.looks')||'[]').find(function(x){return x[0]===id})||[])[1];` +
  `if(l){l=l.split(' ');var n=w.querySelector('.ink-wait');[w,n].forEach(function(e){e.dataset.kind=l[0];e.dataset.theme=l[1]||''});if(l[0]!=='document')n.innerHTML=window.inkLooks[l[0]]||n.innerHTML}}catch(e){}})()`
/**
 * Without the program there is nothing to wait for. The words of the page are shown then.
 * Only the program counts: the host and browser extensions add scripts of their own, and those are often refused.
 * A file missing while a new version goes out has a new name, so the page is asked for again first, as in web/main.tsx.
 */
export const giveUp = `addEventListener('error',function(e){var t=e.target,own=location.origin+'/assets/',lost=t!==window&&t.tagName==='SCRIPT'&&t.src.indexOf(own)===0;` +
  `if(!lost&&!(t===window&&String(e.filename).indexOf(own)===0)||!document.querySelector('.ink-wait-all'))return;` +
  `if(lost)try{var n=+sessionStorage.inkAgain||0;if(n<2){sessionStorage.inkAgain=n+1;setTimeout(function(){location.reload()},600*(n+1));return}delete sessionStorage.inkAgain}catch(x){}` +
  `document.documentElement.classList.add('ink-words')},true)`

/** Nothing shows for .3s, so what opens at once never flickers. --at says how long the wait has lasted already. */
export const waitStyle = `
.ink-wait,.ink-wait-all,.ink-rows{--p:#fff;--b:#ecedf0;--l:#e8e9ec;--s:#f7f7f8;--t:#6d7076;--k:#1a1b1e;box-sizing:border-box}
.ink-rows{--p:var(--rows,var(--if-paper,#fff));--b:color-mix(in srgb,currentColor 9%,transparent)}
:is(.ink-wait,.ink-wait-all)[data-theme=paper]{--p:#faf6ec;--b:#eee6d5;--l:#e8dfcb;--s:#f4efe4}
:is(.ink-wait,.ink-wait-all)[data-theme=pine]{--p:#fdfefd;--b:#e7efeb;--l:#e0e9e4}
:is(.ink-wait,.ink-wait-all)[data-theme=night]{--p:#191816;--b:#2b2926;--l:#34312d;--s:#131210;--t:#9a9387;--k:#f1ede4}
:is(.ink-wait,.ink-wait-all)[data-kind=board]{--p:#f7f7f8;--b:#e6e7ea}
:is(.ink-wait,.ink-rows,.ink-wait-side) i{display:block;border-radius:6px;background:var(--b)}
:is(.ink-wait,.ink-rows,.ink-wait-side) :is(p,h1){margin:0}
.ink-wait{position:absolute;inset:0;overflow:hidden;background:var(--p);container-type:inline-size;font:14px/1.5 'Hanken Grotesk Variable',-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;text-align:left}
.ink-wait>*,.ink-wait-side>*,.ink-rows{animation:ink-wait-in .2s calc(.3s + var(--at,0s)) both}
.ink-wait::after,.ink-rows::after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(100deg,transparent 30%,var(--p) 50%,transparent 70%);opacity:.75;transform:translateX(-100%);animation:ink-wait-pass 1.6s calc(.3s + var(--at,0s)) linear infinite}
@keyframes ink-wait-in{from{opacity:0}}
@keyframes ink-wait-pass{to{transform:translateX(100%)}}
.ink-wait-bar{height:53px;display:flex;align-items:center;padding:0 18px;box-sizing:border-box}
[data-kind=html]>.ink-wait-bar{border-bottom:1px solid var(--l)}
[data-kind=board]>.ink-wait-bar{position:absolute;z-index:1;margin:12px;width:208px;height:42px;padding:0 14px;border-radius:12px;background:#fff;box-shadow:0 0 0 1px #1a1b1e0f}
.ink-wait-words{width:min(740px,100%);margin:0 auto;padding:clamp(36px,5.4cqw,84px) 24px 0;box-sizing:border-box}
[data-open]>.ink-wait-words{padding-top:calc(50px + clamp(36px,5.4cqw,84px))}
@container (min-width:1120px){.ink-wait:not([data-open])>.ink-wait-words{margin-left:max(48px,min((100cqw - 740px)/2,100cqw - 1084px))}}
.ink-wait-words h1{height:52px;margin-bottom:21px;display:flex;align-items:center}.ink-wait-words h1 i{width:44%;height:32px}
.ink-wait-words p{margin-bottom:11px}.ink-wait p i{height:13px;margin:8.6px 0;box-sizing:border-box}.ink-wait-words p i{margin:0;border-block:0 solid;height:13px}.ink-wait-words p{display:grid;gap:17.26px;padding:8.6px 0}
.ink-wait-page{max-width:860px;margin:0 auto;padding:48px 32px 0;box-sizing:border-box}.ink-wait-page>div{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:28px 0 26px}.ink-wait-page>div i{height:104px;border-radius:12px}.ink-wait-page p{margin-bottom:20px}
.ink-wait-board{position:absolute;inset:0;background:radial-gradient(#d9dbdf 1px,transparent 1.1px) 0 0/24px 24px}
.ink-wait-board i{position:absolute;width:18%;height:100px;border-radius:12px;top:34%;left:15%}.ink-wait-board i:nth-child(2){left:41%}.ink-wait-board i:nth-child(3){left:67%}.ink-wait-board i:nth-child(4){left:41%;top:calc(34% + 180px)}
.ink-wait-start{position:absolute;inset:0;padding:62px 20px 0;background:radial-gradient(circle,#12151a26 1px,transparent 1.4px) 0 0/32px 32px}.ink-wait-start>*{width:min(624px,100%);margin:0 auto}
@font-face{font-family:'Ink Heading';src:url(/home/fonts/heading.woff2) format('woff2');font-weight:900;font-display:block}
.ink-wait-title{position:absolute;z-index:1;top:calc(62px + 12vh);left:max(20px,50% - 312px);color:#1a1b1e;font:900 clamp(46px,12vw,76px)/1.14 'Ink Heading','Songti SC','Noto Serif SC',SimSun,serif;letter-spacing:-.015em}
.ink-wait-start>div{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-top:calc(12vh + clamp(46px,12vw,76px)*1.14 + 40px)}.ink-wait-start i{height:124px;border-radius:22px}
.ink-wait-slow{position:absolute;z-index:1;inset:auto 0 max(28px,env(safe-area-inset-bottom));text-align:center;color:var(--t)}.ink-wait-slow b::before{content:'网络有点慢，还在打开…'}.ink-wait-slow b{display:inline-block;padding:8px 14px;border-radius:10px;background:var(--p);font-weight:400}
.ink-wait>.ink-wait-slow{animation:ink-wait-in .3s calc(8s + var(--at,0s)) both}
.ink-wait-all{position:fixed;inset:0;display:flex;background:var(--p)}.ink-wait-all>.ink-wait{position:relative;inset:auto;flex:1;min-width:0}
.ink-wait-side{flex:none;box-sizing:border-box;width:264px;padding:12px 10px;border-right:1px solid var(--l);background:var(--s);overflow:hidden;font:680 15.5px/1.5 'Hanken Grotesk Variable',-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;letter-spacing:-.01em;color:var(--k)}
.ink-wait-side header{display:flex;align-items:center;gap:9px;height:34px;padding:0 0 2px 5px;box-sizing:border-box}.ink-wait-side img{border-radius:8px}.ink-wait-side>i{height:34px;margin-top:8px;border-radius:9px}
.ink-wait-rows{margin-top:8px}.ink-wait-rows>div{display:flex;align-items:center;gap:10px;height:32px;margin-bottom:1px;padding:0 9px}
.ink-wait-all[data-side=rail]>.ink-wait-side{width:56px}[data-side=rail] :is(header b,header img,.ink-wait-rows i+i),.ink-wait-side svg{display:none}[data-side=rail] .ink-wait-side svg{display:block;margin-left:4.5px}
.if-side .ink-wait-side{display:contents}.if-side .ink-wait-side>*{flex:none;margin-top:0}
.ink-wait[data-over]{z-index:3}.ink-wait[data-over=done]{pointer-events:none;-webkit-mask:linear-gradient(transparent 34%,#000 66%) 0 0/100% 300%;mask:linear-gradient(transparent 34%,#000 66%) 0 0/100% 300%;animation:ink-wait-out .36s ease-out both}
@keyframes ink-wait-out{from{-webkit-mask-position:0 100%;mask-position:0 100%}}
.ink-rows{position:relative;overflow:hidden;width:100%}
.ink-rows>div{display:flex;gap:12px;align-items:flex-start;padding:9px 0}.ink-rows>div>div{flex:1;min-width:0}.ink-rows div>i{height:11px;margin:4px 0 9px}.ink-rows>div>i:first-child{flex:none;width:28px;height:28px;margin:2px 0;border-radius:50%}
.ink-rows[data-shape=lines]>i{height:12px;margin:9px 0}.ink-rows[data-shape=list]>div>i:first-child{border-radius:8px}
.ink-rows[data-shape=tiles]{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--tile,120px),1fr));gap:10px}.ink-rows[data-shape=tiles]>i{height:var(--tall,74px);border-radius:12px}
.ink-rows[data-shape=box]{height:var(--tall,240px);border-radius:var(--round,10px)}.ink-rows[data-shape=box]>i{height:100%;margin:0;border-radius:inherit}
.ink-native .ink-rows{--rows:var(--paper)}
.ink-busy{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:inherit}.ink-busy>span{display:inherit;align-items:inherit;gap:inherit}
.ink-busy>i{position:absolute;inset:0;margin:auto;width:15px;height:15px;box-sizing:border-box;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:ink-wait-in .15s .3s both,ink-busy .8s linear infinite}.ink-busy[data-on]>span{animation:ink-busy-out .15s .3s both}
@keyframes ink-busy{to{transform:rotate(360deg)}}@keyframes ink-busy-out{to{opacity:0}}
@media (max-width:759px){.ink-wait-side{display:none}.ink-wait>.ink-wait-bar{padding-left:56px}.ink-wait[data-kind=board]>.ink-wait-bar{padding-left:50px}}
@container (max-width:599px){.ink-wait-words{padding:24px 20px 0}[data-open]>.ink-wait-words{padding-top:74px}.ink-wait-words h1{height:40px;margin-bottom:16px}.ink-wait-words h1 i{height:26px;width:62%}.ink-wait-page{padding:28px 20px 0}.ink-wait-page>div{gap:10px}.ink-wait-page>div i{height:84px}.ink-wait-title{top:calc(62px + 5vh)}.ink-wait-start>div{gap:7px;margin-top:calc(5vh + clamp(46px,12vw,76px)*1.14 + 26px)}.ink-wait-start i{height:82px;border-radius:18px}}
@media (prefers-reduced-motion:reduce){.ink-wait::after,.ink-rows::after{display:none}.ink-busy>i{animation-duration:.15s,2s}}
@media print{.ink-wait,.ink-wait-all,.ink-rows{display:none}}
html:not(.ink-words) .ink-plain{display:none}
.ink-words .ink-wait-all,.ink-stopped .ink-wait-slow{display:none}.ink-stopped .ink-wait::after{animation:none}
`.trim()
