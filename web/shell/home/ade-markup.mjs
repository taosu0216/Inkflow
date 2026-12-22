// A small agent workspace: three agents, three worktrees, one live page. `line` draws an interface icon, `av` an avatar.
export const TREES = [
  { id: 'photo', who: 'claude', name: '夜景', branch: 'city-lights', note: '正在接城市灯光', add: 84, cut: 12, ago: '刚刚', state: 'busy' },
  { id: 'print', who: 'codex', name: '网点地图', branch: 'halftone', note: '24 项测试通过', add: 132, cut: 40, ago: '2 分', state: 'done' },
  { id: 'poster', who: 'cursor', name: '橙色海报', branch: 'poster', note: '等你回答', add: 97, cut: 31, ago: '4 分', state: 'ask' },
]
const AGENT = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor' }
const files = [
  ['src', 0, 'folder-open'],
  ['engine.ts', 1, 'file-code'],
  ['scene.ts', 1, 'file-code', 'M'],
  ['earth.glsl', 1, 'file-code', 'M'],
  ['orbits.bin', 1, 'database', 'A'],
  ['index.html', 0, 'app-window'],
  ['scene.test.ts', 0, 'flask'],
]
export const adeMarkup = ({ line, av, logo, stack }) => `<div class="ade" data-tree="photo">
  <header class="ade-top"><i class="ade-dots"><i></i><i></i><i></i></i><span class="ade-ws">${line('panel-left-open', 15)}<b>头顶</b></span><button type="button" class="ade-find">${line('search', 14)}跳到工作树、文件或命令<kbd>⌘K</kbd></button><span class="ade-who">${stack}</span><span class="ade-share">${line('user-plus', 14)}邀请</span></header>
  <aside class="ade-side"><p class="ade-h">工作树<span>3 个在跑</span>${line('plus', 14)}</p>
    <ul class="ade-trees">${TREES.map(t => `<li><button type="button" data-tree="${t.id}" class="${t.id === 'photo' ? 'on' : ''}"><i class="st ${t.state}"></i><b>${t.name}</b><small>${t.ago}</small><span class="by">${logo(t.who, 13)}<em>${t.note}</em></span><span class="diff"><i>+${t.add}</i><u>−${t.cut}</u></span></button></li>`).join('')}<li class="base">${line('home', 13)}main<small>12 分钟前发布</small></li></ul>
    <p class="ade-h">文件</p><ul class="ade-files">${files.map(([n, d, i, m]) => `<li style="--d:${d}" class="${n === 'scene.ts' ? 'on' : ''}">${line(i, 13)}${n}${m ? `<u class="${m}">${m}</u>` : ''}</li>`).join('')}</ul>
    <div class="ade-use">${[
      ['claude', 42, '2 小时后重置'],
      ['codex', 31, '周四重置'],
    ]
      .map(([w, n, s]) => `<p>${logo(w, 13)}<span class="meter"><i style="width:${n}%"></i></span><b>${n}%</b><small>${s}</small></p>`)
      .join('')}</div></aside>
  <section class="ade-term"><div class="ade-tabs"><span class="tab on"><span class="t-logo">${logo('claude', 14)}</span><span class="t-name">city-lights</span></span><span class="tab ghost">${line('plus', 13)}</span><i class="gap"></i>${line('columns-2', 14)}${line('more-horizontal', 14)}</div>
    <div class="ade-log" role="log" aria-label="终端"></div><div class="ade-in"><i>›</i><span class="typed"></span><i class="caret"></i><small><span>${line('chevrons-right', 12)}自动接受修改</span><em>Opus 5.6</em></small></div></section>
  <section class="ade-code"><div class="ade-tabs"><span class="tab on">${line('file-code', 14)}scene.ts<i class="dirty"></i></span><span class="tab">earth.glsl</span><i class="gap"></i><span class="live"><i></i>改了就生效</span></div>
    <div class="ade-ed"><pre class="nums" aria-hidden="true"></pre><div class="ed-body"><pre class="hl" aria-hidden="true"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="scene.ts，改数字或颜色，右边的地球马上跟着变"></textarea><span class="ed-caret" aria-hidden="true"><b>Claude Code</b></span></div></div></section>
  <section class="ade-view"><div class="ade-bar">${line('arrow-left', 14)}${line('arrow-right', 14)}${line('rotate-cw', 14)}<span class="url">${line('lock', 11)}localhost:5173<em>/city-lights</em></span><span class="seg"><button type="button" class="on" data-size="wide" aria-label="桌面宽度">${line('monitor', 14)}</button><button type="button" data-size="phone" aria-label="手机宽度">${line('smartphone', 14)}</button></span><button type="button" class="pick" aria-pressed="false">${line('mouse-pointer-click', 14)}选元素</button></div>
    <div class="ade-page"><div class="site" data-look="photo"><canvas aria-hidden="true"></canvas><p class="s-name">头顶</p><p class="s-count" data-pick="h1.count"><b>16,957</b><span>颗卫星，此刻都在天上</span></p><ul class="s-key"><li>星链</li><li>其他宽带</li><li>导航</li><li>静止轨道</li></ul><p class="s-clock"><span></span></p><i class="picked"><b></b></i></div></div>
    <div class="ade-thumbs">${TREES.map(t => `<button type="button" data-tree="${t.id}" class="${t.id === 'photo' ? 'on' : ''}"><canvas aria-hidden="true"></canvas><span>${logo(t.who, 13)}${t.name}</span></button>`).join('')}</div></section>
  <footer class="ade-foot"><span>${line('git-branch', 12)}<b class="f-branch">city-lights</b></span><span>${line('circle-check', 12)}24 项通过</span><span>${line('radio', 12)}:5173</span><i class="gap"></i><span class="f-fps">60 帧</span><span>${line('laptop', 12)}本机</span><span>${line('cloud-check', 12)}已保存</span></footer></div>`
export const adeAgent = AGENT
