import { looks } from './globe.js'
import { TREES, adeAgent } from './ade-markup.mjs'
const KEYS = ['starlink', 'broadband', 'navigation', 'geo', 'science'],
  T0 = Date.UTC(2026, 11, 22, 11, 25),
  clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const src = (note, o, colors) =>
  `import { stage } from './engine'\n\n// ${note}\nexport default stage({\n${Object.entries(o)
    .map(([k, v]) => `  ${k}: ${typeof v === 'string' ? `'${v}'` : v},`)
    .join('\n')}\n  colors: {\n${KEYS.map((k, i) => `    ${k}: '${colors[i]}',`).join('\n')}\n  },\n})\n`
const CODE = {
  photo: src('像从空间站往下看', { look: 'photo', lights: 0, clouds: 1, speed: 60, count: 52, lon: 112 }, looks.photo.colors),
  print: src('一粒一粒印出来的地图', { look: 'print', rows: 104, speed: 60, count: 84, lon: 96 }, looks.print.colors),
  poster: src('两种颜色，贴在墙上', { look: 'poster', rows: 84, speed: 60, count: 120, lon: 78 }, looks.poster.colors),
}
const LOG = {
  photo: [
    '<p class="me">› 把夜里的城市灯光接上，别太刺眼</p>',
    '<p><i class="b"></i>先看现在怎么画的。</p>',
    '<p><i class="b g"></i><b>Read</b>(src/earth.glsl)</p><p class="sub">⎿ 212 行</p>',
    '<p><i class="b g"></i><b>Update</b>(src/earth.glsl)</p><p class="sub">⎿ 加 2 行，删 1 行</p><pre class="cut">41 - lit = base * day;</pre><pre class="add">41 + float city = pow(tex(uLightMap, uv), 1.5);\n42 + lit = base * day + city * uLights * night;</pre>',
    '<p><i class="b g"></i><b>Bash</b>(npm test)</p><p class="sub">⎿ <u>✓</u> 24 项通过，1.2 秒</p>',
  ],
  print: [
    '<p class="me">› 做成报纸网点那种感觉，陆地用大点</p>',
    '<p><i class="b x"></i>Explored src/earth.glsl, src/scene.ts</p>',
    '<p><i class="b x"></i>Edited src/earth.glsl <u>+96</u> <s>−28</s></p>',
    '<p><i class="b x"></i>Ran npm test</p><p class="sub">└ 24 passed</p>',
    '<p>按纬度排了 104 行网点，每一行按周长算点数，所以两极不会挤在一起。陆地的点大，海上的点小。</p>',
  ],
  poster: [
    '<p class="me">› 只用两种颜色，像一张海报</p>',
    '<p><i class="b x"></i>Edited scene.ts <u>+97</u> <s>−31</s></p>',
    '<p>橙底米白线。有一处想先问你：</p>',
    '<div class="askbox"><b>「头顶」两个字放在哪？</b><button type="button" data-answer="over">压在地球上</button><button type="button" data-answer="side">放到旁边</button></div>',
  ],
}
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const paint = s =>
  esc(s).replace(/(\/\/.*)|('[^'\n]*')|\b(import|from|export|default)\b|\b(stage)\b|(-?\b\d+(?:\.\d+)?\b)|(\w+)(?=:)/g, (m, c, str, kw, fn, n, prop) =>
    c
      ? `<i class="c">${m}</i>`
      : str
        ? /^'#[0-9a-f]{6}'$/i.test(str)
          ? `<i class="s" style="text-decoration:underline 3px ${str.slice(1, -1)};text-underline-offset:3px">${m}</i>`
          : `<i class="s">${m}</i>`
        : kw
          ? `<i class="k">${m}</i>`
          : fn
            ? `<i class="f">${m}</i>`
            : n
              ? `<i class="n">${m}</i>`
              : `<i class="p">${m}</i>`,
  )
export function read(code) {
  // the settings that the page takes from scene.ts
  const num = (k, d) => {
      const m = code.match(new RegExp(`\\b${k}:\\s*(-?\\d+(?:\\.\\d+)?)`))
      return m ? +m[1] : d
    },
    look = code.match(/look:\s*'(\w+)'/)?.[1]
  const base = looks[look] ? look : 'photo'
  return {
    look: base,
    lights: clamp(num('lights', 0), 0, 6),
    clouds: clamp(num('clouds', 1), 0, 1),
    speed: clamp(num('speed', 60), -4000, 4000),
    count: clamp(num('count', 60), 10, 220),
    rows: clamp(num('rows', 100), 12, 240),
    lon: num('lon', 100),
    colors: [...KEYS.map((k, i) => code.match(new RegExp(`${k}:\\s*'(#[0-9a-fA-F]{6})'`))?.[1] || looks[base].colors[[0, 1, 2, 3, 4][i]]), '#ffffff'],
  }
}
const DESK = { photo: '#050607', print: '#f7f2e7', poster: '#ec4a26' }
export function createAde(host, G, clock, brief) {
  const $ = s => host.querySelector(s),
    $$ = s => [...host.querySelectorAll(s)],
    log = $('.ade-log'),
    hl = $('.hl'),
    area = $('textarea'),
    nums = $('.nums'),
    site = $('.site'),
    canvas = $('.site canvas'),
    count = $('.s-count b'),
    caret = $('.ed-caret'),
    typed = $('.typed'),
    pickBtn = $('.pick'),
    picked = $('.picked'),
    clockText = $('.s-clock span'),
    thumbs = $$('.ade-thumbs button')
  // a phone shows the whole file at once, so it is one without the list of colors
  const files = brief ? Object.fromEntries(Object.entries(CODE).map(([id, text]) => [id, text.replace(/  colors: \{[^}]*\},\n/, '').trimEnd()])) : CODE,
    code = { ...files },
    views = {},
    now = {}
  let tree = 'photo',
    touched = -1e9,
    tick = 0,
    cw = 0
  for (const id in code) {
    now[id] = read(code[id])
    views[id] = { time: T0, lat: 20, dist: 6, spin: 0, lights: 0, count: now[id].count, lon: now[id].lon }
  }
  const measure = () => {
    const probe = document.createElement('span')
    probe.textContent = '0'.repeat(20)
    hl.append(probe)
    cw = probe.offsetWidth / 20
    probe.remove()
  }
  function show() {
    hl.innerHTML = paint(code[tree]) + '\n'
    if (area.value !== code[tree]) area.value = code[tree]
    const n = code[tree].split('\n').length
    if (nums.childElementCount !== n) nums.innerHTML = Array.from({ length: n }, (_, i) => `<i>${i + 1}</i>`).join('')
  }
  function set(text) {
    code[tree] = text
    now[tree] = read(text)
    show()
  }
  area.addEventListener('input', () => {
    touched = performance.now()
    set(area.value)
    caret.classList.remove('on')
  })
  area.addEventListener('focus', () => (touched = performance.now()))
  function select(id, by) {
    const t = TREES.find(t => t.id === id)
    if (!t) return
    tree = id
    host.firstElementChild.dataset.tree = id
    for (const b of $$('button[data-tree]')) b.classList.toggle('on', b.dataset.tree === id)
    $('.t-logo').innerHTML = $(`.ade-trees [data-tree=${id}] img`).outerHTML
    $('.t-name').textContent = $('.f-branch').textContent = t.branch
    $('.url em').textContent = '/' + t.branch
    site.dataset.look = id
    $('.ade-in em').textContent = { claude: 'Opus 5.6', codex: 'GPT-6', cursor: 'Auto' }[t.who]
    log.innerHTML = LOG[id].join('')
    caret.classList.remove('on')
    caret.firstElementChild.textContent = adeAgent[t.who]
    show()
    picked.classList.remove('on')
    log.scrollTop = 1e5
  }
  host.addEventListener('click', e => {
    const t = e.target.closest('button[data-tree]'),
      size = e.target.closest('[data-size]'),
      ans = e.target.closest('[data-answer]')
    if (e.isTrusted && (t || size || ans)) touched = performance.now()
    if (t) select(t.dataset.tree)
    else if (size) {
      site.classList.toggle('phone', size.dataset.size === 'phone')
      $$('[data-size]').forEach(b => b.classList.toggle('on', b === size))
    } else if (ans) answer(ans.dataset.answer)
    else if (e.target.closest('.pick')) {
      touched = performance.now()
      const on = pickBtn.getAttribute('aria-pressed') !== 'true'
      pickBtn.setAttribute('aria-pressed', on)
      if (!on) picked.classList.remove('on')
    } else if (e.target.closest('.site') && pickBtn.getAttribute('aria-pressed') === 'true') {
      typed.textContent = `[${picked.dataset.name}] `
      pickBtn.setAttribute('aria-pressed', false)
    }
  })
  site.addEventListener('pointermove', e => {
    if (pickBtn.getAttribute('aria-pressed') !== 'true') return
    outline(e.target.closest('[data-pick]') || canvas)
  })
  function outline(el) {
    const w = el.offsetWidth,
      h = el.offsetHeight
    Object.assign(picked.style, { left: el.offsetLeft + 'px', top: el.offsetTop + 'px', width: w + 'px', height: h + 'px' })
    picked.dataset.name = el.dataset.pick || 'canvas#earth'
    picked.firstElementChild.textContent = `${picked.dataset.name}  ${w} × ${h}`
    picked.classList.add('on')
  }
  function answer(v) {
    site.classList.toggle('over', v === 'over')
    const box = $('.askbox')
    if (box) {
      box.outerHTML = `<p class="me">› ${v === 'over' ? '压在地球上' : '放到旁边'}</p><p><i class="b x"></i>Edited scene.ts <u>+3</u> <s>−1</s></p>`
      log.scrollTop = 1e5
    }
  }
  async function edit(key, value, per = 70) {
    // an agent changes one value, letter by letter
    const m = new RegExp(`(\\b${key}:\\s*)(-?[\\d.]+)`).exec(code[tree])
    if (!m) return
    let a = m.index + m[1].length,
      len = m[2].length
    const line = code[tree].slice(0, a).split('\n'),
      row = line.length - 1,
      col = line.at(-1).length
    if (!cw) measure()
    const put = n => (caret.style.translate = `${(col + n) * cw}px ${row * 20}px`)
    caret.classList.add('on')
    put(len)
    hl.parentElement.parentElement.scrollTop = Math.max(0, row * 20 - 90)
    await clock.wait(420)
    while (len) {
      code[tree] = code[tree].slice(0, a + len - 1) + code[tree].slice(a + len)
      len--
      show()
      put(len)
      await clock.wait(60)
    }
    for (const ch of String(value)) {
      set(code[tree].slice(0, a + len) + ch + code[tree].slice(a + len))
      len++
      put(len)
      await clock.wait(per)
    }
    nums.children[row]?.classList.add('ai')
  }
  async function print(html, wait = 420) {
    log.insertAdjacentHTML('beforeend', html)
    log.scrollTop = 1e5
    await clock.wait(wait)
  }
  async function ask(text) {
    typed.textContent = ''
    for (const c of text) {
      typed.textContent += c
      await clock.wait(55)
    }
    await clock.wait(350)
    typed.textContent = ''
    await print(`<p class="me">› ${esc(text)}</p>`, 300)
  }
  const state = (id, s, note) => {
    const b = $(`.ade-trees [data-tree=${id}]`)
    b.querySelector('.st').className = 'st ' + s
    if (note) b.querySelector('em').textContent = note
  }
  function reset() {
    for (const id in files) {
      code[id] = files[id]
      now[id] = read(files[id])
      views[id].lights = 0
    }
    $$('.nums .ai').forEach(i => i.classList.remove('ai'))
    site.classList.remove('over', 'phone')
    $$('[data-size]').forEach(b => b.classList.toggle('on', b.dataset.size === 'wide'))
    state('photo', 'busy', '正在接城市灯光')
    state('poster', 'ask', '等你回答')
    typed.textContent = ''
  }
  function render(dt, density) {
    tick++
    const s = now[tree],
      v = views[tree],
      k = 1 - Math.exp(-dt / 260)
    v.lights += (s.lights - v.lights) * k
    v.count += (s.count - v.count) * k
    v.time += dt * s.speed
    v.drift = (v.drift || 0) + dt * 0.0011
    let d = s.lon - v.lon
    d = ((((d + 540) % 360) + 360) % 360) - 180
    v.lon += d * k
    const w = canvas.offsetWidth,
      h = canvas.offsetHeight
    if (!w) return
    const phone = w < 330,
      R = s.look === 'poster' ? Math.min(w * 0.39, h * 0.42) : Math.min(w * 0.43, h * 0.46),
      hero = s.look === 'photo'
    G.globe.draw(canvas, {
      w,
      h,
      dpr: density,
      time: v.time,
      sun: G.sun(v.time),
      look: s.look,
      bg: DESK[s.look],
      lon: v.lon + v.drift,
      lat: v.lat,
      dist: hero ? 3.4 : 6,
      radius: hero ? R * 1.5 : R,
      ox: phone || s.look === 'poster' ? 0 : w * 0.12,
      oy: hero ? -h * (phone ? 0.2 : 0.26) : phone ? -h * 0.08 : -h * 0.02,
      lights: v.lights,
      clouds: s.clouds,
      rows: s.rows,
      colors: s.colors,
      stars: hero ? 0.8 : 0,
      dot: hero ? 0.8 : 0.95,
      trail: s.look === 'poster' ? { some: true, span: 6.3, seg: 80, alpha: 0.09 } : null,
      tracks: [{ el: G.data.notable['天宫'], color: hero ? '#ffffff' : s.look === 'print' ? '#1c2b25' : '#fff1dc', width: 1.8 }],
    })
    const size = (v.count * clamp(w / 600, 0.5, 1.3)).toFixed(1) + 'px'
    if (count.style.fontSize !== size) count.style.fontSize = size
    if (tick % 12 === 0) clockText.textContent = new Date(v.time + 8 * 36e5).toISOString().slice(0, 16).replace('T', ' ')
    if (picked.classList.contains('on') && picked.dataset.name === 'h1.count') outline($('.s-count'))
    for (const n of dt ? (tick % 2 ? [] : [(tick % 6) / 2]) : [0, 1, 2]) {
      const id = TREES[n].id,
        c = thumbs[n].firstElementChild,
        s = now[id],
        v = views[id],
        w = c.offsetWidth,
        h = c.offsetHeight
      if (id !== tree) {
        v.time += dt * 6 * s.speed
        v.drift = (v.drift || 0) + dt * 0.0066
      }
      if (w)
        G.globe.draw(c, {
          w,
          h,
          dpr: density,
          time: v.time,
          sun: G.sun(v.time),
          look: s.look,
          bg: DESK[s.look],
          lon: s.lon + (v.drift || 0),
          lat: 20,
          dist: 6,
          radius: h * 0.4,
          lights: id === tree ? v.lights : s.lights,
          clouds: s.clouds,
          rows: 44,
          colors: s.colors,
          dot: 0.55,
          air: 1,
        })
    }
  }
  select('photo')
  return {
    select,
    edit,
    print,
    ask,
    answer,
    outline,
    state,
    reset,
    render,
    set,
    get tree() {
      return tree
    },
    busyUser: () => performance.now() - touched < 20000,
    // turning to another place, or a number growing
    lively: () => Math.abs(now[tree].lon - views[tree].lon) % 360 > 0.6 || Math.abs(now[tree].count - views[tree].count) > 0.4,
    pickBtn,
    picked,
    log,
    thumbs,
    site,
  }
}
