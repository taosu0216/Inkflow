/**
 * The front page as complete HTML: people see it at once, and agents can read it without running scripts.
 * scripts/build.mjs writes the result for the server. The scripts next to this file then play how each scene came about.
 * {origin} becomes the address the page is served from.
 */
import { readFileSync } from 'node:fs'
import { adeMarkup } from './ade-markup.mjs'
import { MARK } from './mark.js'
import { lineIconMarkup } from 'kubai-icons/runtime'
const LINE =
  'arrow-left arrow-right arrow-up-right app-window bold check chevron-down chevrons-right circle circle-check circle-help cloud-check code columns-2 copy database eraser file-code file-text flask folder-open git-branch hand home italic laptop link list list-checks list-ordered lock maximize message-circle monitor more-horizontal mouse-pointer-click panel-left-open pencil plug plus quote radio redo-2 rotate-cw search send shapes smartphone smile square sticky-note table terminal type underline undo-2 user-plus zoom-in zoom-out rocket pointer thumbs-up'.split(
    ' ',
  )
const lines = Object.fromEntries(await Promise.all(LINE.map(async n => [n, (await import(`kubai-icons/line/icons/${n}`)).default])))
const GLASS = 'file-text shapes app-window atom folder terminal sparkles plug layers'.split(' '),
  glasses = Object.fromEntries(await Promise.all(GLASS.map(async n => [n, (await import(`kubai-icons/icons/${n}`)).default])))
const line = (name, size = 18) =>
  `<svg class="i" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${lineIconMarkup(lines[name], { strokeWidth: 2 })
    .replace(/__K__/g, name)
    .replace(/ pathLength="1"/g, '')}</svg>`
// Each copy keeps its own gradients: a shared sprite would lose the colour.
let made = 0
const glass = (name, size, color) =>
  `<svg class="g" data-ki="${name}" viewBox="${glasses[name].viewBox || '0 -3 31 31'}" width="${size}" height="${size}" style="--ki-c:${color}" aria-hidden="true">${glasses[name].markup.replace(/__K__/g, 'g' + made++)}</svg>`
const base = '/home',
  names = { xiaolin: '小林', ayuan: '阿远', you: '你', claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor' },
  faces = { xiaolin: 'lin', ayuan: 'yuan', you: 'su' }
const logo = (id, size = 16) => `<img class="logo" src="${base}/agents/${id}.svg" alt="" width="${size}" height="${size}">`
const isAgent = id => ['claude', 'codex', 'cursor'].includes(id)
const av = id =>
  isAgent(id)
    ? `<i class="av a" data-c="${id}" aria-hidden="true"><img src="${base}/agents/${id}.svg" alt=""></i>`
    : `<i class="av p" data-c="${id}" aria-hidden="true"><img src="${base}/people/${faces[id]}.webp" alt=""></i>`
const cur = id =>
  `<div class="cur ${isAgent(id) ? 'a' : 'p'}" data-c="${id}" data-cur="${id}" aria-hidden="true"><svg class="ptr" viewBox="0 0 20 22" width="20" height="22"><path d="M2.6 1.3 17.3 8.2c1 .5.9 1.9-.1 2.2l-5.7 1.8-2.9 5.3c-.5 1-1.9.8-2.2-.2L1.2 2.9C.9 1.8 1.7.9 2.600 1.300Z"/></svg><span class="tag">${isAgent(id) ? logo(id, 15) : ''}${names[id]}</span><span class="say"></span></div>`
const stack = ids => `<span class="stack">${ids.map(av).join('')}</span>`
const mark = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><path d="${MARK}"/></svg>`
// damped springs as CSS easing: one settles calmly, one pops
const spring = (z, w = 11) => {
  const d = w * Math.sqrt(1 - z * z),
    pts = []
  for (let i = 0; i <= 40; i++) {
    const t = i / 40
    pts.push(+(1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t))).toFixed(4))
  }
  pts[40] = 1
  return `linear(${pts.join(',')})`
}
/* hand-drawn shapes for the board, from a fixed seed */
let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  r1 = n => n.toFixed(1)
const curve = (p, closed) => {
  let d = `M${r1(p[0][0])} ${r1(p[0][1])}`
  for (let i = 0; i < p.length - (closed ? 0 : 1); i++) {
    const n = p.length,
      a = p[closed ? (i - 1 + n) % n : Math.max(0, i - 1)],
      b = p[i % n],
      c = p[(i + 1) % n],
      e = p[closed ? (i + 2) % n : Math.min(n - 1, i + 2)]
    d += `C${r1(b[0] + (c[0] - a[0]) / 6)} ${r1(b[1] + (c[1] - a[1]) / 6)} ${r1(c[0] - (e[0] - b[0]) / 6)} ${r1(c[1] - (e[1] - b[1]) / 6)} ${r1(c[0])} ${r1(c[1])}`
  }
  return d
}
const loop = (cx, cy, rx, ry, rot, wob = 3, turn = 1.05, from = -1.2) =>
  curve(
    Array.from({ length: 26 }, (_, i) => {
      const a = from + (i / 25) * Math.PI * 2 * turn,
        x = rx * Math.cos(a) + (rnd() - 0.5) * wob,
        y = ry * Math.sin(a) + (rnd() - 0.5) * wob,
        c = Math.cos(rot),
        s = Math.sin(rot)
      return [cx + x * c - y * s, cy + x * s + y * c]
    }),
  )
const scribble = (cx, cy, w, h, n) =>
  curve(
    Array.from({ length: n * 2 }, (_, i) => {
      const t = i / (n * 2 - 1),
        k = Math.sin(Math.PI * (t * 0.86 + 0.07))
      return [cx - w / 2 + w * t + (i % 2 ? 1 : -1) * h * 0.22 * k + (rnd() - 0.5) * 5, cy + (((i % 2 ? 1 : -1) * h) / 2) * k * (0.75 + rnd() * 0.3)]
    }),
  )
const sat = (x, y, a) => {
  const c = Math.cos(a),
    s = Math.sin(a),
    q = (u, v) => `${r1(x + u * c - v * s)} ${r1(y + u * s + v * c)}`
  return `M${q(-7, -7)}L${q(7, -7)}L${q(7, 7)}L${q(-7, 7)}ZM${q(-7, 0)}L${q(-13, 0)}M${q(-13, -7)}L${q(-34, -7)}L${q(-34, 7)}L${q(-13, 7)}ZM${q(-23, -7)}L${q(-23, 7)}M${q(7, 0)}L${q(13, 0)}M${q(13, -7)}L${q(34, -7)}L${q(34, 7)}L${q(13, 7)}ZM${q(23, -7)}L${q(23, 7)}`
}
const sk = (d, color, w = 3.4, kind = '') => `<path class="sk ${kind}" pathLength="1" d="${d}" stroke="${color}" stroke-width="${w}"/>`
// GitHub's own mark, from its Octicons set (MIT)
const github = `<svg viewBox="0 0 16 16" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>`
const request = '请阅读 {origin}/llms.txt ，用 inkFlow 做一份《周末活动方案》，需要我决定的地方做成选项。'
const kinds = [
  ['document', '文档', 'file-text', '#eb5a36'],
  ['board', '白板', 'shapes', '#e59a08'],
  ['html', '网页', 'app-window', '#109a74'],
  ['react', '应用', 'atom', '#e8476a'],
  ['bundle', '项目', 'folder', '#4a525c'],
]
const status = '<p class="hint"><span class="status" role="status" aria-live="polite"></span></p>'
const quick = () =>
  `<p class="quick">${kinds.map(([kind, label, name, color]) => `<a href="/new${kind === 'bundle' ? '?open=workspace" title="选一个 ZIP，整个前端项目直接打开' : ''}" data-create="${kind}">${glass(name, 28, color)}${label}</a>`).join('')}</p>`
// The published works the page shows. A local preview can point to its own copies.
const WORKS = JSON.parse(readFileSync(process.env.INKFLOW_HOME_WORKS || new URL('./works.json', import.meta.url), 'utf8'))
const head = (id, icon, color, title, sub) => {
  const work = WORKS[id.slice(2)]
  return `<header class="cap">${glass(icon, 46, color)}<div><h2 id="${id}">${title}</h2><p>${sub}</p></div>${work ? `<a class="open" href="${work}" target="_blank" rel="noopener"><span>打开这件作品</span>${line('arrow-up-right', 16)}</a>` : ''}</header>`
}
const invite = `<span class="ib">${line('user-plus', 15)}邀请协作</span>`
const room = (icon, title, ids) =>
  `<span class="r-title">${line(icon, 16)}${title}</span><span class="r-right">${stack(ids)}<span class="r-saved">${line('cloud-check', 15)}已保存</span>${line('message-circle', 17)}${invite}</span>`
// a place on the wide board, then on a phone's: the sketch fills one screen and the plan the next
const spot = ([x, y], [mx, my], more = '') => `style="--x:${x}px;--y:${y}px;--mx:${mx}px;--my:${my}px;${more}"`
const note = (id, wide, small, r, color, text) => `<div class="note ${color}" data-task="${id}" ${spot(wide, small, `--r:${r}deg`)}>${text}</div>`
const task = (id, [x, y, w], [mx, my, mw], color, text) => `<div class="task ${color}" id="${id}" ${spot([x, y], [mx, my], `--w:${w}px;--mw:${mw}px`)}>${text}</div>`
const command = (name, color, label, code, aria) =>
  `<li><p>${glass(name, 24, color)}${label}</p><code>${code}</code><button type="button" class="copy mini" data-copy="${code}" aria-label="${aria}">${line('copy', 15)}<span class="btn-label">复制</span></button></li>`

export const home = () => {
  const body = `<header class="nav"><a class="brand" href="/">${mark}inkFlow</a><a class="btn plain small signin" href="/#account=login">登录</a><a class="btn plain small" href="https://github.com/taosu0216/Inkflow">${github}GitHub</a></header>
<main class="stage"><canvas class="ground" aria-hidden="true"></canvas><div class="world">
<section class="frame f-hero" data-frame="hero" data-box="0,0,1320,780" aria-labelledby="h-hero">
  <div class="hero-copy"><h1 id="h-hero"><span>多人多&nbsp;agent</span><span>协同工作区域</span></h1>
    ${quick()}<nav class="recent" id="recent" aria-labelledby="h-recent" hidden><h2 id="h-recent">接着写</h2><ul></ul><a class="all" href="/new?open=workspace">全部${line('arrow-right', 15)}</a></nav>${status}</div>
  <div class="pin"><canvas class="earth" aria-hidden="true"></canvas><p class="work-tag">${stack(['xiaolin', 'ayuan', 'you', 'claude', 'codex', 'cursor'])}<span>正在改<b>《头顶》</b></span></p>
  <ul class="legend"><li><p>此刻在轨<b>16,957</b></p></li>${[
    [0, '星链', '11,138', '#e8622c'],
    [4, '科研遥感', '3,251', '#2c323a'],
    [1, '其他宽带', '1,834', '#12a07a'],
    [3, '静止轨道', '551', '#e8476a'],
    [2, '导航', '167', '#e9a400'],
  ]
    .map(([k, n, c, col]) => `<li><button type="button" data-kind="${k}" style="--c:${col}"><i></i>${n}<b>${c}</b></button></li>`)
    .join('')}</ul>
  <svg class="lead" aria-hidden="true"><path/></svg><div class="station" aria-hidden="true"><b>天宫</b><span>高 <output>389</output> 公里</span><span>每秒 <output>7.67</output> 公里</span></div>
  <div class="thread"><p class="q">${av('ayuan')}<span><b>阿远</b>天宫在哪？孩子一定会问。</span></p><p class="a">${av('claude')}<span><b>Claude Code</b>标出来了，跟着它飞。</span></p></div>
  ${['xiaolin', 'ayuan', 'claude', 'codex', 'cursor'].map(cur).join('')}</div>
</section>
<section class="frame f-board" data-frame="board" data-box="1660,120,1320,810" id="board" aria-labelledby="h-board"><div class="pin">${head('h-board', 'shapes', '#e59a08', '先在白板上想清楚', '随手画、随手贴，agent 排成计划。')}
  <div class="win board"><div class="r-bar">${room('shapes', '《头顶》怎么做', ['xiaolin', 'ayuan', 'you', 'claude'])}</div>
    <div class="surface"><svg class="ink" viewBox="0 0 1320 680" aria-hidden="true"><g class="sketch">
      ${sk(loop(352, 344, 108, 106, 0, 5, 1.06), '#1d2127', 4)}${sk(scribble(320, 318, 90, 72, 9), '#2f9e6b', 5)}${sk(scribble(394, 386, 72, 50, 7), '#2f9e6b', 5)}${sk(loop(352, 344, 192, 56, -0.34, 4, 1.02, 0.4), '#e8622c', 3.4)}${sk(loop(352, 344, 178, 66, 0.62, 4, 1.02, 2.2), '#e8476a', 3.4)}${sk(sat(533, 280, -0.34), '#1d2127', 2.6, 'stamp')}${sk(sat(207, 241, 0.62), '#1d2127', 2.6, 'stamp')}${sk('M66 130C160 121 330 126 478 119', '#e8622c', 5)}</g>
      ${[
        ['t2>t-test', 0.22],
        ['t4>t-test', 0.5],
        ['t5>t-test', 0.3],
        ['t-test>t-ship', 0],
      ]
        .map(([j, to]) => `<g class="arw" data-join="${j}" data-to="${to}"><path/><path/></g>`)
        .join('')}</svg>
      <p class="hand big" ${spot([64, 80], [18, 12])}>头顶到底有多少颗卫星？</p><p class="hand" ${spot([580, 304], [316, 92], '--r:-4deg')}>90 分钟<br>转一圈</p><p class="hand" ${spot([118, 190], [62, 104], '--r:3deg')}>天宫</p>
      ${note('t1', [528, 92], [14, 300], 2, 'yellow', '一眼看出<br>有多少颗')}${note('t2', [24, 292], [138, 296], -3, 'pink', '天宫在哪？<br>孩子一定会问')}${note('t3', [40, 502], [18, 386], 2, 'orange', '夜里的城市<br>灯光要亮')}${note('t4', [226, 510], [142, 384], -2, 'mint', '点一颗，<br>看它叫什么')}${note('t5', [412, 504], [264, 390], 3, 'yellow', '手机上<br>也要能转')}${note('t6', [536, 392], [262, 304], -2, 'mint', '轨道数据<br>每天更新')}
      <i class="brush"></i>
      <div class="plan"><b>今天做完</b></div><ol class="axis">${[10, 12, 14, 16, 18].map((h, i) => `<li ${spot([846 + i * 101, 126], [470 + i * 79.5, 50])}>${h}:00</li>`).join('')}</ol>
      ${[
        ['claude', 'Claude Code'],
        ['codex', 'Codex'],
        ['cursor', 'Cursor'],
        ['xiaolin', '小林、阿远'],
      ]
        .map(([id, n], i) => `<div class="lane" ${spot([722, 156 + i * 98], [466, 74 + i * 84])}>${av(id)}<b>${n}</b></div>`)
        .join('')}
      ${task('t3', [846, 172, 126], [470, 106, 100], 'orange', '打开城市灯光')}${task('t2', [998, 172, 126], [589, 106, 100], 'pink', '标出天宫')}${task('t6', [846, 270, 126], [470, 190, 100], 'mint', '每天更新轨道')}${task('t4', [998, 270, 126], [589, 190, 100], 'mint', '点一颗看名字')}${task('t1', [846, 368, 152], [470, 274, 119], 'yellow', '按归属数清楚')}${task('t5', [1024, 368, 126], [609, 274, 100], 'yellow', '手机也能转')}${task('t-test', [1150, 466, 112], [706, 358, 100], 'white', '大家试一遍')}<div class="task ship" id="t-ship" ${spot([1108, 562], [656, 414], '--w:154px;--mw:150px')}>${line('rocket', 18)}18:00 上线</div>${['xiaolin', 'ayuan', 'you', 'claude'].map(cur).join('')}</div>
    <div class="r-tools">${['pointer', 'hand', 'pencil', 'eraser', '', 'arrow-up-right', 'type', 'sticky-note', 'square', 'circle', 'smile', 'shapes'].map((n, i) => (n ? `<i${i ? '' : ' class="on"'}>${line(n, 17)}</i>` : '<u></u>')).join('')}</div></div></div></section>
<section class="frame f-doc" data-frame="doc" data-box="3320,0,1240,810" id="doc" aria-labelledby="h-doc">${head('h-doc', 'file-text', '#eb5a36', '文档里能放活的内容', '留条评论，agent 当场改图。')}
  <div class="win doc"><div class="r-bar">${room('file-text', '天上有多少颗卫星', ['xiaolin', 'ayuan', 'codex'])}</div>
    <div class="paper"><h3>天上每三颗卫星，有两颗是星链</h3><p>到今天，有 <b>16,957</b> 颗卫星还在工作。一个点就是一颗，换一种排法试试。</p>
      <div class="hold"><div class="embed"><div class="sorts" role="radiogroup" aria-label="怎么排"><i class="thumb" aria-hidden="true"></i>${[
        ['now', '此刻的位置'],
        ['owner', '归属'],
        ['height', '高度'],
        ['year', '发射年份'],
      ]
        .map(([k, n]) => `<button type="button" role="radio" data-sort="${k}" aria-checked="${k === 'owner'}">${n}</button>`)
        .join('')}</div><p class="fact">星链有 11,138 颗，占了三分之二。</p>
        <div class="chart"><canvas class="swarm" role="img" aria-label="16,957 颗卫星按归属分组：星链 11,138，科研、遥感和其他 3,251，其他宽带星座 1,834，地球静止轨道 551，导航 167，空间站和飞船 16"></canvas><ul class="swarm-labels"></ul></div></div></div>
      <p class="tail">首页做成什么样，先让三个 agent 各出一版，大家再定：<span class="choice">${line('circle-help', 14)}待选择${line('chevron-down', 13)}</span></p></div>
    <div class="margin"><p class="q">${av('ayuan')}<span><b>阿远</b><i class="t">能不能也按发射年份排？</i></span></p><p class="a">${av('codex')}<span><b>Codex</b><i class="t">加好了，多了一个按钮。</i></span></p></div>
    ${['xiaolin', 'ayuan', 'codex'].map(cur).join('')}</div></section>
<section class="frame f-web" data-frame="web" data-box="3260,1180,1360,830" id="web" aria-labelledby="h-web">${head('h-web', 'app-window', '#109a74', '<span>做成网页，</span><span>整个项目都能放进来</span>', '改一个数字，网页马上跟着变。')}<div class="ade-host">${adeMarkup({ line, av, logo, stack: stack(['xiaolin', 'ayuan']) })}</div>${['xiaolin', 'ayuan'].map(cur).join('')}<div hidden>${cur('claude')}</div></section>
<section class="frame f-pick" data-frame="pick" data-box="1660,1260,1320,830" id="pick" aria-labelledby="h-pick" data-step="4">
  <div class="pick-head"><h2 id="h-pick"><span>agent&nbsp;出方案，</span><span>你们来选</span></h2><p class="said">${av('you')}<span class="t">《头顶》的首页，三个 agent 各做一版，要真的能转。</span></p></div>
  <div class="posters">${[
    [
      'photo',
      'claude',
      '像从空间站往下看',
      `<div class="p-photo"><p class="p-top"><b>头顶</b><span>12 月 22 日 19:25</span></p><p class="big"><output>16,957</output></p><p class="p-sub">颗卫星，正从你头上飞过</p><span class="p-tag">天宫</span></div>`,
    ],
    ['print', 'codex', '一粒一粒印出来的地图', `<div class="p-print"><b class="v">头顶</b><p class="no">16,957</p><p class="no2">颗卫星<br>此刻都在天上</p></div>`],
    ['poster', 'cursor', '两种颜色，贴在墙上', `<div class="p-poster"><p class="p-line"><span>16,957 颗</span><span>此刻在轨</span></p><b class="giant">头顶</b></div>`],
  ]
    .map(
      ([id, who, idea, page]) =>
        `<article class="poster k-${id}" data-votes="2"><div class="wait" aria-hidden="true"><i></i></div><div class="face"><canvas aria-hidden="true"></canvas>${page}</div><footer>${av(who)}<span><b>${names[who]}</b><em>${idea}</em></span><span class="votes">${line('thumbs-up', 15)}<i class="faces">${av('xiaolin')}${av('ayuan')}</i></span></footer></article>`,
    )
    .join('')}</div>
  <div class="pick-thread"><p class="q">${av('ayuan')}<span><b>阿远</b>选这个。灯光再亮些，把天宫标出来。</span></p><p class="a">${av('claude')}<span><b>Claude Code</b>都改好了。</span></p></div>
  <div class="pick-foot"><ol class="steps" aria-label="过程">${['提要求', '三版一起做', '大家来选', '留言，当场改', '发布'].map((s, i) => `<li><button type="button">${s}</button></li>`).join('')}</ol><div class="ship"><span class="publish">${line('send', 16)}发布</span>${WORKS.overhead ? `<a class="link" href="${WORKS.overhead}" target="_blank" rel="noopener">${line('link', 15)}打开《头顶》${line('arrow-up-right', 15)}</a>` : `<span class="link">${line('link', 15)}《头顶》</span>`}<span class="readers">${[1, 2, 3, 4].map(n => `<i><img src="${base}/people/r${n}.webp" alt=""></i>`).join('')}已经有人在看</span></div></div>
  ${['claude', 'codex', 'cursor', 'xiaolin', 'ayuan', 'you'].map(cur).join('')}
</section>
<section class="frame f-agents" data-frame="agents" data-box="0,1180,1320,780" id="agents" aria-labelledby="h-agents">
  <div class="ag-left"><h2 id="h-agents">接上你在用的 agent，<br>复制一句话就行</h2><div class="say-box"><p>请阅读 <a href="{origin}/llms.txt">{origin}/llms.txt</a> ，用 inkFlow 做一份《周末活动方案》，需要我决定的地方做成选项。</p><button type="button" class="btn solid copy" data-copy="${request}">${line('copy', 17)}<span class="btn-label">复制这句话</span></button></div>
    <ul class="works-with" aria-label="可以配合使用的 agent">${[
      ['claude', 'Claude Code'],
      ['codex', 'Codex'],
      ['cursor', 'Cursor'],
      ['gemini', 'Gemini CLI'],
      ['opencode', 'OpenCode'],
      ['copilot', 'Copilot CLI'],
      ['antigravity', 'Antigravity'],
    ]
      .map(([id, name]) => `<li>${logo(id, 22)}<span>${name}</span></li>`)
      .join('')}</ul>
    <ul class="cmds">${command('terminal', '#eb5a36', '命令行工具', 'npm install -g https://github.com/taosu0216/Inkflow/releases/latest/download/inkflow.tgz', '复制命令行工具的安装命令')}${command('sparkles', '#e59a08', '技能，agent 会在合适时自己用', 'npx skills add taosu0216/Inkflow --skill inkflow', '复制技能的安装命令')}${command('plug', '#109a74', 'MCP，以 Claude Code 为例', 'claude mcp add --transport http inkflow {origin}/mcp', '复制 MCP 命令')}</ul></div>
  <div class="term" aria-label="agent 在终端里做这件事的样子"><header><i></i><i></i><i></i><span>${logo('claude', 14)}Claude Code</span></header><div class="term-body">
    <p class="me">› <span class="t">请阅读 inkflow.page/llms.txt ，用 inkFlow 做一份《周末活动方案》，需要我决定的地方做成选项。</span></p><p data-w="500"><i class="b"></i>先读一下说明。</p><p data-w="500"><i class="b g"></i><b>Fetch</b>(inkflow.page/llms.txt)</p><p data-w="900"><i class="b g"></i><b>inkflow · create_document</b></p><p class="sub" data-w="400">⎿ 《周末活动方案》，14 段，1 处等你决定</p><p class="sub addr" data-w="300">⎿ inkflow.page/room/9c41d7</p><p data-w="1500"><i class="b o"></i>小林在文档里选了<u>做陶艺</u>，阿远留言：下午三点以后才有空。</p><p data-w="1100"><i class="b g"></i><b>inkflow · edit_document</b></p><p class="sub" data-w="400">⎿ 时间改到 15:30，预算按 6 个人重算</p><p data-w="600">改好了。还差集合地点，等你们定。</p></div></div>
</section>
<section class="frame f-close" data-frame="close" data-box="560,2320,1480,880" aria-labelledby="h-close"><div class="sky"><canvas class="horizon" aria-hidden="true"></canvas><h2 id="h-close">叫上你的 agent，<br>开一张新的</h2>${quick()}${status}${['xiaolin', 'ayuan', 'claude', 'codex', 'cursor'].map(cur).join('')}</div>
  <footer class="foot"><div><p class="brand">${mark}inkFlow</p></div><ul><li><a href="/docs/start">做第一件作品</a></li><li><a href="/docs/agents">连接 agent</a></li><li><a href="/docs/pricing">免费，查看容量限制</a></li></ul><ul><li><a href="/docs/document">文档</a></li><li><a href="/docs/board">白板</a></li><li><a href="/docs/page">网页</a></li><li><a href="/docs/bundle">项目包</a></li></ul><ul><li><a href="/llms.txt">llms.txt</a></li><li><a href="/openapi.json">OpenAPI</a></li><li><a href="https://github.com/taosu0216/Inkflow">GitHub</a></li></ul><p class="credit">轨道数据 CelesTrak，2026 年 12 月 22 日。地面、灯光和云图来自 NASA。</p></footer></section>
</div><svg class="links-flow" aria-hidden="true"></svg></main><div class="spacer" aria-hidden="true"></div>
<aside class="isle" aria-label="画布地图"><div class="isle-map"><svg class="isle-lines" viewBox="0 0 252 164" aria-hidden="true"></svg>${[
    ['hero', '首页', '<u></u>'],
    ['board', '白板', '<u></u><u></u><u></u><u></u>'],
    ['doc', '文档', '<u></u><u></u><u></u>'],
    ['web', '网页', '<u></u><u></u>'],
    ['pick', '挑方案', '<u></u><u></u><u></u>'],
    ['agents', '连接 agent', '<u></u>'],
    ['close', '开一张新的', '<u></u>'],
  ]
    .map(([id, n, art]) => `<button type="button" data-stop="${id}" class="s-${id}" aria-label="到「${n}」">${art}</button>`)
    .join(
      '',
    )}<i class="lens"></i></div><div class="isle-pill"><svg class="isle-ring" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><circle cx="24" cy="24" r="20.5"/><circle cx="24" cy="24" r="20.5" pathLength="1"/></svg><svg class="isle-icon" width="24" height="24" aria-hidden="true"></svg><span class="isle-name"></span></div></aside><div class="you-tag" aria-hidden="true">你</div>`
  // Runs before anything is painted, so the page does not jump when its scripts arrive. The numbers are those of world.js.
  const early = `(e=>{const w=innerWidth,h=innerHeight,c=e.classList,s=(k,v)=>e.style.setProperty(k,v);if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;if(w>=1000&&h>=560){const z=Math.min((w-56)/1320,(h-120)/780,1.2)*.989;s('--z',z);s('--x',document.documentElement.clientWidth/2-660*z+'px');s('--y',h/2+32-390*z+'px');c.add('is-canvas')}else if(w<=760&&h>460)c.add('is-phone');setTimeout(()=>window.inkHome||c.remove('is-canvas','is-phone'),9000)})(document.currentScript.parentElement)`
  return `<div class="ink-home" style="--spring:${spring(0.72)};--pop:${spring(0.42, 15)}"><script>${early}</script>${body}</div>`
}
