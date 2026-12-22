// Injected beside client.js, only into a draft that the reader may edit. It answers what is under a point and what
// an element looks like, and it shows the values being tried. Every choice is made on the other side of the port.
// Parts of the element picking follow Anti Web Slop's editor (MIT, see THIRD_PARTY.md).
function inspectInkflow(say) {
  const computed = window.getComputedStyle.bind(window), frame = window.requestAnimationFrame.bind(window)
  const styles = ['font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'color', 'display', 'flex-direction',
    'justify-content', 'justify-items', 'align-items', 'row-gap', 'column-gap', 'width', 'height', 'max-width', 'max-height', 'min-width', 'min-height',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'border-top-left-radius', 'border-top-width', 'border-top-style', 'border-top-color', 'background-color', 'background-image', 'opacity', 'translate', 'box-shadow']

  // A text node's words before any trial. Names and matches use these, so a trial never renames an element.
  const originals = new WeakMap()
  const original = node => originals.get(node)?.before ?? node.nodeValue
  const hidden = node => !!node.parentElement?.closest('script,style,noscript,template')
  const pieces = el => [...el.childNodes].filter(node => node.nodeType === 3 && original(node).trim())
  const tidy = text => text.replace(/\s+/g, ' ').trim()
  // Where the nodes of a reordered element stood before. Names, paths and matches go by that, so a trial never renames anything.
  const home = new Map(), arranged = new Map()
  const nodesOf = node => home.get(node) ?? node.childNodes
  const childrenOf = el => home.has(el) ? home.get(el).filter(node => node.nodeType === 1) : [...el.children]
  function said(el) {
    let text = ''
    const read = node => {
      if (node.nodeType === 3) { if (!hidden(node)) text += original(node) + ' ' }
      else if (node.nodeType === 1) for (const child of nodesOf(node)) { if (text.length >= 200) return; read(child) }
    }
    read(el)
    return tidy(text).slice(0, 80)
  }

  // From the body down, unless an id of its own says where to start.
  function path(el) {
    const parts = []
    for (let at = el; at && at !== document.body && at !== document.documentElement; at = at.parentElement) {
      if (at.id && document.querySelectorAll('#' + CSS.escape(at.id)).length === 1) return ['#' + CSS.escape(at.id), ...parts].join('>')
      const same = at.parentElement ? childrenOf(at.parentElement).filter(item => item.localName === at.localName) : [at]
      parts.unshift(CSS.escape(at.localName) + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(at) + 1) + ')' : ''))
    }
    return ['body', ...parts].join('>')
  }
  // Each step down from the body, with what would tell this element from its siblings.
  function trail(el) {
    const steps = []
    for (let at = el; at && at !== document.body; at = at.parentElement) {
      if (at === document.documentElement || steps.length > 60) return []
      const same = childrenOf(at.parentElement).filter(item => item.localName === at.localName)
      steps.unshift([at.localName, same.indexOf(at), same.length, at.id, at.getAttribute('class') ?? ''])
    }
    return steps
  }

  // A picture of the work arrives as its bytes, with the address it is stored under at the end.
  const swapped = new Map()
  function address(el) {
    const value = (swapped.has(el) ? swapped.get(el).src : el.getAttribute('src') ?? el.getAttribute('href')) ?? ''
    const stored = value.startsWith('data:') ? value.indexOf('#asset:') : -1
    return (stored < 0 ? value : value.slice(stored + 1)).slice(0, 300)
  }

  // React keeps the component that drew an element beside it. Names shortened by a build are left out.
  function components(el) {
    const key = Object.keys(el).find(name => name.startsWith('__reactFiber$'))
    const found = []
    for (let at = key && el[key], steps = 0; at && found.length < 3 && steps < 60; at = at.return, steps++) {
      const name = typeof at.type === 'function' ? at.type.displayName || at.type.name : ''
      if (/^[A-Z][A-Za-z0-9_$]{2,30}$/.test(name) && !found.includes(name)) found.push(name)
    }
    return found.join(' < ')
  }

  const found = new Map(), names = new WeakMap()
  function ref(el) {
    if (!el) return null
    let selector = names.get(el)
    if (!selector || found.get(selector) !== el) {
      selector = path(el)
      if (selector.length > 600) return null
      names.set(el, selector)
      found.set(selector, el)
    }
    return { selector, said: said(el) }
  }
  function resolve(wanted) {
    if (!wanted) return null
    const known = found.get(wanted.selector)
    if (known?.isConnected) return known
    let el = null
    try { el = document.querySelector(wanted.selector) } catch { return null }
    const tag = /([a-z][\w-]*)(?::nth-of-type\(\d+\))?$/i.exec(wanted.selector)?.[1]
    // The page may have been rewritten. The same words on the same kind of element are still that element.
    if (wanted.said && tag && (!el || said(el) !== wanted.said)) {
      const same = [...document.getElementsByTagName(tag)].filter(item => said(item) === wanted.said)
      el = same.length === 1 ? same[0] : el?.id ? el : null
    }
    if (el) { found.set(wanted.selector, el); names.set(el, wanted.selector) }
    return el
  }

  const outer = el => el === document.body || el === document.documentElement
  function under(x, y) {
    for (let el of document.elementsFromPoint(x, y)) {
      if (outer(el)) continue
      while (el.ownerSVGElement) el = el.ownerSVGElement
      return el
    }
    return null
  }
  // A heading, a paragraph or a button is picked whole though it is made of pieces. Another press goes inside.
  function entire(el) {
    const whole = el.closest('h1,h2,h3,h4,h5,h6,p,button,label,summary,a')
    if (!whole || whole === el) return el
    if (el instanceof SVGElement && !whole.matches('button,a,summary')) return el
    return whole.querySelector('div,img,video,section,article,p,h1,h2,h3,h4,ul,ol') ? el : whole
  }

  function textAt(x, y, hit) {
    const caret = document.caretPositionFromPoint?.(x, y)
    let node = caret ? caret.offsetNode : document.caretRangeFromPoint?.(x, y)?.startContainer
    if (node?.nodeType !== 3 || !original(node).trim() || !hit.contains(node)) {
      const walker = document.createTreeWalker(hit, NodeFilter.SHOW_TEXT)
      do node = walker.nextNode()
      while (node && (hidden(node) || !original(node).trim()))
    }
    return node && writable(node.parentElement) ? { el: node.parentElement, index: pieces(node.parentElement).indexOf(node) } : null
  }
  const writable = el => !(el instanceof SVGElement) && !el.closest('script,style,textarea,select') && !outer(el)

  const visible = el => { const box = el.getBoundingClientRect(); return box.width > 0 || box.height > 0 }
  const children = el => el instanceof SVGElement ? [] : [...el.children].filter(item => !item.matches('script,style,br') && visible(item))

  // Built from the same parts: the same classes, or the same spot inside a container that repeats.
  function alike(el, depth = 4) {
    const classes = el.getAttribute('class')?.trim()
    if (classes) return [...document.getElementsByTagName(el.localName)].filter(item => item.getAttribute('class')?.trim() === classes)
    const parent = el.parentElement
    if (!parent || outer(parent) || !depth) return [el]
    const at = childrenOf(parent).indexOf(el)
    const list = alike(parent, depth - 1).map(item => childrenOf(item)[at]).filter(item => item?.localName === el.localName)
    return list.includes(el) ? list : [el]
  }

  const box = rect => ({ x: rect.left, y: rect.top, w: rect.width, h: rect.height })
  // What an element stands among, for moving it to another place there.
  function seat(el) {
    const parent = el.parentElement
    if (!parent || el === document.body || parent === document.documentElement) return null
    const first = childrenOf(parent), now = [...parent.children]
    if (first.length < 2 || first.length > 60 || now.length !== first.length) return null
    const order = now.map(child => first.indexOf(child)), named = ref(parent)
    if (!named || order.includes(-1)) return null
    const shown = children(parent), visibleAt = now.flatMap((child, i) => shown.includes(child) ? [i] : [])
    const style = computed(parent)
    return {
      parent: named, tag: parent.localName, classes: parent.getAttribute('class') ?? '', trail: trail(parent), component: components(parent),
      display: style.display, direction: style.flexDirection, kids: first.map(child => child.localName + ' ' + said(child).slice(0, 40)),
      order, at: now.indexOf(el), visible: visibleAt, boxes: visibleAt.map(i => box(now[i].getBoundingClientRect())),
    }
  }
  function detail(el, group, main) {
    const style = computed(el), parent = el.parentElement && computed(el.parentElement)
    const words = tidy(el.getAttribute('aria-label') || said(el) || el.getAttribute('alt') || el.getAttribute('placeholder') || '').slice(0, 60)
    const own = pieces(el).length > 0
    return {
      tag: el.localName, words, box: box(el.getBoundingClientRect()),
      trail: trail(el), link: address(el), component: components(el),
      // Only the last one picked can be dragged.
      seat: main ? seat(el) : null, inner: main && /flex|grid/.test(style.display) ? children(el).slice(0, 40).map(item => box(item.getBoundingClientRect())) : [],
      // A picture with other sizes of its own cannot be swapped by one address.
      picture: el.localName === 'img' && !el.closest('picture') && !(swapped.has(el) ? swapped.get(el).srcset : el.hasAttribute('srcset')),
      svg: el instanceof SVGElement,
      text: writable(el) && (own || el.matches('h1,h2,h3,h4,h5,h6,p,button,label,summary,a,li,span') && !!said(el) && !el.querySelector('div,p,ul,ol,section,article,table')),
      // Its words can be typed over at once: all of them sit directly in it.
      plain: writable(el) && own && ![...el.children].some(item => said(item)),
      kids: children(el).length, alike: group.length,
      parent: parent ? { display: parent.display, direction: parent.flexDirection } : { display: '', direction: '' },
      style: Object.fromEntries(styles.map(name => [name, style.getPropertyValue(name)])),
    }
  }

  // Where to lay the typing box over one run of words, and how those words look.
  function writing(el, index) {
    const node = pieces(el)[index]
    if (!node) return null
    const style = computed(el), rect = el.getBoundingClientRect(), range = document.createRange()
    range.selectNodeContents(node)
    const edge = side => parseFloat(style.getPropertyValue('padding-' + side)) + parseFloat(style.getPropertyValue('border-' + side + '-width'))
    const alone = el.childNodes.length === 1, inline = style.display === 'inline'
    const run = range.getBoundingClientRect(), own = alone || !run.height
    let back = 'rgb(255, 255, 255)'
    for (let at = el; at; at = at.parentElement) {
      const value = computed(at).backgroundColor
      if (value !== 'transparent' && !/,\s*0\)$/.test(value)) { back = value; break }
    }
    return {
      x: inline ? rect.left : rect.left + edge('left'), w: inline ? rect.width : rect.width - edge('left') - edge('right'),
      y: own ? rect.top + (inline ? 0 : edge('top')) : run.top, h: own ? rect.height - (inline ? 0 : edge('top') + edge('bottom')) : run.height,
      family: style.fontFamily, size: style.fontSize, weight: style.fontWeight, slant: style.fontStyle, line: style.lineHeight,
      spacing: style.letterSpacing, align: style.textAlign, transform: style.textTransform, color: style.color, back,
      value: tidy(node.nodeValue),
    }
  }

  const sheet = document.createElement('style')
  let items = [], before = false, on = false, marked = [], written = [], missing = [], told = '[]'
  function clear() {
    for (const [el, nodes] of home) el.append(...nodes.filter(node => node.parentNode === el), ...[...el.childNodes].filter(node => !nodes.includes(node)))
    home.clear()
    arranged.clear()
    for (const [el, kept] of swapped) {
      if (el.getAttribute('src') !== kept.shown) continue
      if (kept.src === null) el.removeAttribute('src')
      else el.setAttribute('src', kept.src)
      if (kept.srcset !== null) el.setAttribute('srcset', kept.srcset)
    }
    swapped.clear()
    marked.forEach(([el, name]) => el.removeAttribute(name))
    // Words the page itself has changed since are left as they are.
    written.forEach(node => { const kept = originals.get(node); if (node.nodeValue === kept.after) node.nodeValue = kept.before })
    marked = []
    written = []
  }
  function swap(el, src) {
    swapped.set(el, { src: el.getAttribute('src'), srcset: el.getAttribute('srcset'), shown: src })
    el.setAttribute('src', src)
    el.removeAttribute('srcset')
  }
  // The elements change places. Words and spaces between them stay where they were.
  function arrange(el, order) {
    const nodes = [...el.childNodes], elements = nodes.filter(node => node.nodeType === 1)
    if (elements.length !== order.length) return false
    home.set(el, nodes)
    let next = 0
    el.append(...nodes.map(node => node.nodeType === 1 ? elements[order[next++]] : node))
    arranged.set(el, [...el.children])
    return true
  }
  function apply() {
    clear()
    missing = []
    // Without a running transition a new value shows as it is dragged.
    let rules = on ? '*{transition:none!important}\n' : ''
    const ordered = before ? [] : [...items.filter(item => item.all), ...items.filter(item => !item.all)]
    // Everything is found before anything moves.
    const moves = []
    ordered.forEach((item, number) => {
      const el = resolve(item)
      if (!el) return missing.push(item.selector)
      const name = 'data-inkflow-e' + number
      for (const target of item.all ? alike(el) : [el]) {
        target.setAttribute(name, '')
        marked.push([target, name])
        if (item.src && target === el && el.localName === 'img') swap(el, item.src)
      }
      if (item.css.length) rules += '[' + name + '][' + name + ']{' + item.css.map(([key, value]) => key + ':' + value + '!important').join(';') + '}\n'
      // Look up every run first, so writing one does not renumber the next.
      const runs = pieces(el)
      for (const [index, value] of item.words) {
        const node = runs[index]
        if (!node) continue
        const old = originals.get(node), start = old && node.nodeValue === old.after ? old.before : node.nodeValue
        const after = /^\s*/.exec(start)[0] + value + /\s*$/.exec(start)[0]
        originals.set(node, { before: start, after })
        node.nodeValue = after
        written.push(node)
      }
      if (item.order) moves.push([el, item])
    })
    for (const [el, item] of moves) if (!arrange(el, item.order)) missing.push(item.selector)
    // A trial whose element has gone is kept, and said to be gone.
    if (!before && JSON.stringify(missing) !== told) {
      told = JSON.stringify(missing)
      say({ type: 'missing', selectors: missing })
    }
    if (!sheet.isConnected) document.documentElement.append(sheet)
    if (sheet.textContent !== rules) sheet.textContent = rules
  }

  let watch = { hover: null, picked: [], writing: null }, last = '', looping = false, ticks = 0
  function report() {
    const hover = resolve(watch.hover), elements = watch.picked.map(resolve)
    let group = []
    const picked = elements.map((el, number) => {
      if (!el) return null
      const same = alike(el).slice(0, 200)
      if (number === elements.length - 1) group = same.filter(item => item !== el).slice(0, 40).map(item => box(item.getBoundingClientRect()))
      return detail(el, same, number === elements.length - 1)
    })
    const typed = watch.writing && resolve(watch.writing)
    const state = { hover: hover && box(hover.getBoundingClientRect()), picked, group, writing: typed ? writing(typed, watch.writing.index) : null }
    const next = JSON.stringify(state)
    if (next === last) return
    last = next
    say({ type: 'state', seq: watch.seq, ...state })
  }
  const astray = () => [...arranged].some(([el, expected]) => !el.isConnected || expected.some((child, i) => el.children[i] !== child))
  function tick() {
    if (!on && !items.length) { looping = false; return }
    // A page that redraws itself drops the marks. Content drawn late by a script is looked for now and then.
    const found = () => items.some(item => missing.includes(item.selector) && resolve(item))
    if (marked.some(([el]) => !el.isConnected) || written.some(node => !node.isConnected) || astray() || missing.length && ++ticks % 30 === 0 && found()) apply()
    if (on) report()
    frame(tick)
  }
  const run = () => { if (!looping) { looping = true; frame(tick) } }

  function scroll({ x, y, dx, dy }) {
    for (let at = document.elementFromPoint(x, y); at && !outer(at); at = at.parentElement) {
      const style = computed(at)
      const down = dy && /auto|scroll/.test(style.overflowY) && (dy < 0 ? at.scrollTop > 0 : at.scrollTop + at.clientHeight < at.scrollHeight - 1)
      const across = dx && /auto|scroll/.test(style.overflowX) && (dx < 0 ? at.scrollLeft > 0 : at.scrollLeft + at.clientWidth < at.scrollWidth - 1)
      if (down || across) return at.scrollBy({ left: dx, top: dy, behavior: 'instant' })
    }
    window.scrollBy({ left: dx, top: dy, behavior: 'instant' })
  }

  // What the page already uses, most often first, so a new value need not be invented.
  function tokens() {
    const all = document.body.querySelectorAll('*'), step = Math.max(1, Math.floor(all.length / 900))
    const count = { size: new Map(), space: new Map(), radius: new Map(), color: new Map() }
    const add = (map, value) => map.set(value, (map.get(value) ?? 0) + 1)
    const number = (map, value) => { const n = parseFloat(value); if (/^[\d.]+px$/.test(value) && n > 0 && n < 200 && Number.isInteger(n)) add(map, n) }
    for (let i = 0; i < all.length; i += step) {
      const style = computed(all[i])
      number(count.size, style.fontSize)
      for (const side of ['top', 'right', 'bottom', 'left']) { number(count.space, style.getPropertyValue('padding-' + side)); number(count.space, style.getPropertyValue('margin-' + side)) }
      number(count.space, style.rowGap)
      number(count.radius, style.borderTopLeftRadius)
      add(count.color, style.color)
      add(count.color, style.backgroundColor)
      if (style.borderTopWidth !== '0px') add(count.color, style.borderTopColor)
    }
    add(count.color, computed(document.body).backgroundColor)
    const top = (map, max) => [...map].sort((a, b) => b[1] - a[1]).slice(0, max).map(entry => entry[0])
    return { sizes: top(count.size, 8).sort((a, b) => a - b), spaces: top(count.space, 8).sort((a, b) => a - b),
      radii: top(count.radius, 6).sort((a, b) => a - b), colors: top(count.color, 30) }
  }

  return function handle(data) {
    if (data.type === 'mode') {
      on = data.on
      last = ''
      apply()
      run()
      // Whoever asks may not have heard what is missing.
      say({ type: 'missing', selectors: missing })
      if (on) say({ type: 'tokens', ...tokens() })
    } else if (data.type === 'trial') {
      items = data.items
      before = data.before
      apply()
      run()
    } else if (data.type === 'watch') {
      watch = data
      last = ''
      report()
    } else if (data.type === 'point') {
      const hit = under(data.x, data.y)
      if (data.want === 'text') {
        const text = hit && textAt(data.x, data.y, hit)
        return say({ type: 'ref', id: data.id, ref: text ? ref(text.el) : ref(hit && entire(hit)), index: text?.index })
      }
      let next = hit && entire(hit), deeper = false
      const from = resolve(data.from)
      // Pressing inside what is already picked goes one level further in.
      if (from && hit && from.contains(hit) && next.contains(from)) {
        let child = hit
        while (child !== from && child.parentElement !== from) child = child.parentElement
        next = child
        deeper = child !== from
      }
      say({ type: 'ref', id: data.id, ref: ref(next), deeper })
    } else if (data.type === 'walk') {
      const el = resolve(data.from)
      const parent = el?.parentElement
      let next = null, index
      if (!data.from) next = children(document.body)[0]
      else if (data.to === 'parent') next = parent && !outer(parent) ? parent : null
      else if (data.to === 'child') next = el && children(el)[0]
      else if (data.to === 'text') { next = el; index = el && pieces(el).length ? 0 : undefined }
      else if (parent) {
        const list = children(parent), at = list.indexOf(el)
        next = list[(at + (data.to === 'next' ? 1 : -1) + list.length) % list.length]
      }
      say({ type: 'ref', id: data.id, ref: ref(next), index })
    } else if (data.type === 'scroll') scroll(data)
    else if (data.type === 'where') say({ type: 'where', id: data.id, x: scrollX, y: scrollY })
    // After a save the page loads again. It goes back to where the reader was, once its scripts have drawn it.
    else if (data.type === 'return') for (const wait of [0, 250]) setTimeout(() => window.scrollTo({ left: data.x, top: data.y, behavior: 'instant' }), wait)
    else if (data.type === 'reveal') resolve(data.ref)?.scrollIntoView({ block: data.block, behavior: 'instant' })
  }
}
