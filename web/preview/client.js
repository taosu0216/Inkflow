// Injected as text inside the sandbox. All host state stays on the other side of the port.
function connectInkflow(demo, inspector) {
  const pending = new Map()
  const subscriptions = new Map()
  let sequence = 0

  // Page code runs after this script. Whatever touches the private port is taken now, so a page
  // cannot replace it, catch the port, and send requests that no person asked for.
  const apply = Reflect.apply, getter = (type, name) => Object.getOwnPropertyDescriptor(type.prototype, name).get
  const dataOf = getter(MessageEvent, 'data'), portsOf = getter(MessageEvent, 'ports'), sourceOf = getter(MessageEvent, 'source')
  const stop = Event.prototype.stopImmediatePropagation, post = MessagePort.prototype.postMessage
  const listen = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage').set
  const host = window.parent, activation = navigator.userActivation
  const activeOf = activation && getter(window.UserActivation, 'isActive')
  const acted = () => !!activation && apply(activeOf, activation, [])
  let port, inspect
  const say = message => apply(post, port, [message])

  function answer(event) {
    const data = apply(dataOf, event, [])
    if (data.place) { places(data.place); return }
    if (data.inspect) { (inspect ??= inspector?.(message => say({ inspected: message })))?.(data.inspect); return }
    if (data.collection) {
      subscriptions.get(data.collection)?.forEach(callback => queueMicrotask(callback))
      return
    }
    const item = pending.get(data.id)
    if (!item) return
    pending.delete(data.id)
    clearTimeout(item.timer)
    if (data.error) item.reject(Object.assign(Error(data.error), { code: data.code }))
    else item.resolve(data.value)
  }
  const ready = new Promise(resolve => {
    function receive(event) {
      if (!event.isTrusted || apply(sourceOf, event, []) !== host || apply(dataOf, event, []) !== 'inkflow:ready') return
      const given = apply(portsOf, event, [])[0]
      if (!given) return
      apply(stop, event, [])
      removeEventListener('message', receive, true)
      port = given
      apply(listen, port, [answer])
      // The port itself never travels through a promise, where a page could read it.
      resolve()
    }
    // Registered first and in the capture phase, so no later listener sees this message.
    addEventListener('message', receive, true)
  })

  // Comments point at elements. Only the page can say where an element is, so the host asks.
  const words = node => (node.innerText || node.getAttribute('aria-label') || node.getAttribute('alt') || node.value || '').toString().replace(/\s+/g, ' ').trim().slice(0, 60)
  function describe(node) {
    const parts = []
    for (let at = node; at && at !== document.body && at !== document.documentElement; at = at.parentElement) {
      if (at.id && document.querySelectorAll('#' + CSS.escape(at.id)).length === 1) { parts.unshift('#' + CSS.escape(at.id)); break }
      const tag = at.localName, same = at.parentElement ? [...at.parentElement.children].filter(item => item.localName === tag) : [at]
      parts.unshift(CSS.escape(tag) + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(at) + 1) + ')' : ''))
    }
    return parts.join('>') || 'body'
  }
  function find({ selector, text }) {
    let node = null
    try { node = document.querySelector(selector) } catch { return null }
    if (!text || node && words(node) === text) return node
    const tag = /([\w-]+)(?::nth-of-type\(\d+\))?$/.exec(selector)
    const moved = tag && !selector.endsWith('#' + tag[1]) ? [...document.getElementsByTagName(tag[1])].filter(item => words(item) === text) : []
    if (moved.length) return moved[0]
    // An element with its own id is still itself after an edit. A bare position may now hold something else.
    return node && node.id ? node : null
  }
  // The exact words a comment is about. Spaces do not count: a line break in the page and one in the selection differ.
  const ranges = new Map(), bare = text => text.replace(/\s+/g, '').toLowerCase()
  function search(root, item) {
    const wanted = bare(item.quote.replace(/…$/, ''))
    const letters = [], at = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest('script,style,noscript,template')) continue
      const text = node.nodeValue
      for (let i = 0; i < text.length; i++) if (/\S/.test(text[i])) { letters.push(text[i].toLowerCase()[0]); at.push([node, i]) }
    }
    const all = letters.join(''), box = root.getBoundingClientRect()
    let best = null, nearest = Infinity
    // The same words can stand in several places. The one closest to where they were chosen is meant.
    for (let from = wanted ? all.indexOf(wanted) : -1, tries = 0; from >= 0 && tries < 200; from = all.indexOf(wanted, from + 1), tries++) {
      const range = document.createRange(), [end, offset] = at[from + wanted.length - 1]
      range.setStart(...at[from])
      range.setEnd(end, offset + 1)
      const first = range.getClientRects()[0]
      const far = first ? Math.hypot(first.left - box.left - box.width * item.x, first.top - box.top - box.height * item.y) : 1e9
      if (far < nearest) { nearest = far; best = range }
    }
    return best
  }
  function passage(item, node) {
    const known = ranges.get(item.key)
    if (known?.startContainer.isConnected && known.endContainer.isConnected && bare(known.toString()).startsWith(bare(item.quote.replace(/…$/, '')))) return known
    const range = node && search(node, item) || node !== document.body && search(document.body, item) || null
    if (range) ranges.set(item.key, range)
    else ranges.delete(item.key)
    return range
  }
  let shaded = { keys: [], active: '' }
  function shade() {
    if (!window.CSS?.highlights || !window.Highlight) return
    for (const [name, keys] of [['inkflow-threads', shaded.keys.filter(key => key !== shaded.active)], ['inkflow-thread', [shaded.active]]]) {
      const found = keys.map(key => ranges.get(key)).filter(Boolean)
      if (found.length) CSS.highlights.set(name, new Highlight(...found))
      else CSS.highlights.delete(name)
    }
    if (!shaded.keys.length || document.getElementById('inkflow-shade')) return
    const sheet = document.createElement('style')
    sheet.id = 'inkflow-shade'
    sheet.textContent = '::highlight(inkflow-threads){background-color:#f6dd8a66}::highlight(inkflow-thread){background-color:#f7cf5fb8}'
    document.documentElement.append(sheet)
  }

  // Words chosen in the page are told to the host, which shows its own button beside them.
  let choosing = false, pressing = false, waiting, told = ''
  function chosen() {
    const selection = getSelection(), quote = selection && !selection.isCollapsed && selection.rangeCount ? selection.toString().replace(/\s+/g, ' ').trim() : ''
    if (!quote) return null
    const range = selection.getRangeAt(0), inside = range.commonAncestorContainer
    const node = inside.nodeType === 1 ? inside : inside.parentElement
    const rects = [...range.getClientRects()].filter(rect => rect.width && rect.bottom > 0 && rect.top < innerHeight)
    if (!node || !rects.length) return null
    const selector = describe(node), whole = selector.length > 220 || node === document.documentElement ? document.body : node
    const box = whole.getBoundingClientRect(), first = range.getClientRects()[0], edge = ({ left, right, top, bottom }) => ({ left, right, top, bottom })
    const part = (value, size) => size ? Math.round(Math.max(0, Math.min(1, value / size)) * 1e4) / 1e4 : 0
    return { selector: whole === node ? selector : 'body', text: words(whole), quote: quote.slice(0, 300), x: part(first.left - box.left, box.width), y: part(first.top - box.top, box.height),
      start: edge(rects[0]), end: edge(rects[rects.length - 1]) }
  }
  function choose() {
    clearTimeout(waiting)
    // A button that moves under a drag would get in its way. A release outside the window is never heard, so words that
    // have stood still for a while count as chosen too.
    waiting = setTimeout(() => {
      const value = chosen(), next = JSON.stringify(value)
      if (next === told) return
      told = next
      say({ selected: value })
    }, pressing ? 500 : 60)
  }
  function listenForWords() {
    if (choosing) return
    choosing = true
    document.addEventListener('selectionchange', choose)
    addEventListener('pointerdown', event => { pressing = event.pointerType === 'mouse' }, true)
    // The host puts its button away by itself when something else is pressed, so what it was told last no longer counts.
    const again = () => { pressing = false; told = ''; choose() }
    for (const type of ['pointerup', 'pointercancel', 'focus']) addEventListener(type, again, true)
    addEventListener('pointermove', event => { if (pressing && !event.buttons) again() }, { passive: true })
    addEventListener('scroll', choose, true)
    // A press on discussed words opens the discussion. Any other press lets the host put an open one away.
    addEventListener('click', event => {
      const free = getSelection()?.isCollapsed !== false
      const key = free && shaded.keys.find(key => [...ranges.get(key)?.getClientRects() ?? []].some(box =>
        event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom))
      say({ opened: key || '' })
    }, true)
    addEventListener('resize', choose)
  }

  // Choosing a place for a comment: one element with a press, or any part of the page with a frame drawn by the mouse.
  // While it goes on the page itself hears nothing of the pointer. The host draws what is pointed at.
  let picking = 'off', drawn, over = false, ended = false
  const cross = document.createElement('style')
  cross.textContent = '*,*::before,*::after{cursor:crosshair!important}'
  const solid = 'a,button,img,input,select,textarea,label,svg,canvas,video,[role]'
  function thing(x, y) {
    let node = document.elementFromPoint(x, y)
    node = node?.closest('svg') ?? node
    // A word in bold is part of its sentence. A link or a picture is a thing of its own.
    while (node?.parentElement && node !== document.body && !node.matches(solid) && getComputedStyle(node).display === 'inline') node = node.parentElement
    if (!node || node === document.body || node === document.documentElement) return null
    const box = node.getBoundingClientRect()
    // The wrapper around everything is the page, not a thing on it.
    return box.width * box.height > innerWidth * innerHeight * .85 && node.children.length ? null : node
  }
  const edges = ({ left, right, top, bottom }) => ({ left, right, top, bottom })
  const share = (value, size) => size ? Math.round(Math.max(0, Math.min(1, value / size)) * 1e4) / 1e4 : 0
  function within(node, area) {
    const found = [], walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), range = document.createRange()
    let length = 0
    for (let at = walker.nextNode(), tries = 0; at && tries < 4000 && length < 130; at = walker.nextNode(), tries++) {
      const text = at.nodeValue.replace(/\s+/g, ' ').trim()
      if (!text || at.parentElement?.closest('script,style,noscript,template')) continue
      range.selectNodeContents(at)
      const box = range.getBoundingClientRect(), x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2
      if (box.width && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) { found.push(text); length += text.length }
    }
    return found.join(' ').slice(0, 130)
  }
  function placed(node, area, framed) {
    let selector = node ? describe(node) : 'body'
    // An address too long to keep is given from further out, where it is shorter.
    while (selector.length > 220 && node && node !== document.body) { node = node.parentElement; selector = describe(node) }
    if (!node || node === document.body || node === document.documentElement) { node = document.body; selector = 'body' }
    const box = node.getBoundingClientRect(), text = node === document.body ? '' : words(node)
    const place = { selector, text, x: share(area.left - box.left, box.width), y: share(area.top - box.top, box.height) }
    if (area.right > area.left) Object.assign(place, { w: share(area.right - area.left, box.width), h: share(area.bottom - area.top, box.height) })
    return { ...place, covers: framed ? within(node, area) : area.right > area.left ? words(node) : '' }
  }
  const framed = event => {
    const x = drawn.x - scrollX, y = drawn.y - scrollY
    return { left: Math.min(x, event.clientX), right: Math.max(x, event.clientX), top: Math.min(y, event.clientY), bottom: Math.max(y, event.clientY) }
  }
  const away = () => { if (over) { over = false; say({ picked: { none: true } }) } }
  function point(event) {
    const { type, clientX: x, clientY: y } = event
    if (picking === 'off' || !event.isTrusted) return
    const now = picking === 'on' || event.altKey
    // The click that ends a choice belongs to it, even when the key was let go first.
    const last = ended && /^(?:mouseup|click|auxclick)$/.test(type)
    if (type === 'pointerdown' || type === 'click') ended = false
    if (!now && !drawn && !last) { away(); return }
    // A finger still scrolls. Everything else is kept from the page.
    apply(stop, event, [])
    if (event.pointerType !== 'touch' || !type.startsWith('pointer')) event.preventDefault()
    if (type === 'pointerdown') {
      if (event.button) return
      drawn = { x: x + scrollX, y: y + scrollY, moved: false, id: event.pointerId }
      if (event.pointerType === 'mouse') try { document.documentElement.setPointerCapture(event.pointerId) } catch { /* It may have been let go already. */ }
    } else if (type === 'pointermove') {
      if (drawn && event.pointerType !== 'touch') {
        const area = framed(event)
        drawn.moved ||= Math.max(area.right - area.left, area.bottom - area.top) > 6
        if (drawn.moved) { over = true; say({ picked: { over: area, framing: true } }); return }
      }
      if (event.pointerType === 'touch') return
      const node = thing(x, y)
      if (!node) { away(); return }
      over = true
      say({ picked: { over: edges(node.getBoundingClientRect()) } })
    } else if (type === 'pointercancel') { drawn = undefined; away() }
    else if (type === 'pointerup' && drawn) {
      const area = framed(event), node = thing(x, y), { moved } = drawn
      drawn = undefined
      ended = true
      if (moved && area.right - area.left > 6 && area.bottom - area.top > 6) {
        // The smallest thing that holds the whole frame. It moves with that when the page changes.
        let root = document.elementFromPoint((area.left + area.right) / 2, (area.top + area.bottom) / 2)
        root = root?.closest('svg') ?? root
        const holds = box => box.left <= area.left + 1 && box.top <= area.top + 1 && box.right >= area.right - 1 && box.bottom >= area.bottom - 1
        while (root && root !== document.body && !holds(root.getBoundingClientRect())) root = root.parentElement
        say({ picked: { over: area, framing: true, place: placed(root, area, true) } })
      } else {
        const box = node ? edges(node.getBoundingClientRect()) : { left: x, right: x, top: y, bottom: y }
        say({ picked: { over: box, place: placed(node, box) } })
      }
    }
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'mouseover', 'click', 'dblclick', 'auxclick', 'dragstart'])
    addEventListener(type, event => { if (port) point(event) }, { capture: true, passive: false })
  document.documentElement.addEventListener('pointerleave', () => { if (!drawn) away() })
  addEventListener('scroll', () => { if (!drawn) away() }, true)
  addEventListener('keyup', event => { if (event.key === 'Alt' && picking === 'held' && !drawn) away() }, true)

  const watched = new Map()
  let watching = false, scheduled = false, last = ''
  function places({ watch, reveal, select, shade: marks, pick }) {
    if (pick !== undefined) {
      picking = pick
      if (pick === 'on') document.documentElement.append(cross)
      else { cross.remove(); if (pick === 'off') drawn = undefined; away() }
      return
    }
    if (select !== undefined) {
      if (select) listenForWords()
      else getSelection()?.removeAllRanges()
      return
    }
    if (marks) { shaded = marks; shade(); report(); return }
    if (reveal) {
      const node = find(reveal), range = reveal.quote && passage(reveal, node)
      ;(range ? range.startContainer.parentElement : node)?.scrollIntoView({ block: 'center' })
      // A frame can be a small part of something much taller than the window.
      if (node && reveal.h !== undefined) {
        const box = node.getBoundingClientRect(), off = box.top + box.height * (reveal.y + reveal.h / 2) - innerHeight / 2
        if (Math.abs(off) > innerHeight * .3) scrollBy({ top: off, behavior: 'instant' })
      }
      report()
      return
    }
    watched.clear()
    watch.forEach(item => watched.set(item.key, item))
    last = ''
    report()
    if (watching) return
    watching = true
    addEventListener('scroll', report, true)
    addEventListener('resize', report)
    new MutationObserver(report).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true })
  }
  function report() {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(tell)
  }
  function tell() {
    scheduled = false
    const found = [...watched.values()].map(item => {
      const node = find(item), range = item.quote && passage(item, node)
      if (range) {
        const boxes = range.getClientRects(), box = boxes[0], end = boxes[boxes.length - 1]
        return [item.key, { foot: end && { x: end.left, y: end.bottom }, x: box?.right ?? 0, y: box ? (box.top + box.bottom) / 2 : 0, top: box?.top ?? 0, bottom: box?.bottom ?? 0, hidden: !box }]
      }
      // Words that are gone from the page are gone, even if what held them is still there.
      const box = !item.quote && node && node.getBoundingClientRect()
      if (box && item.w !== undefined) {
        const left = box.left + box.width * item.x, top = box.top + box.height * item.y, right = left + box.width * item.w, bottom = top + box.height * item.h
        return [item.key, { x: right, y: top, top, bottom, foot: { x: left, y: bottom }, box: { left, right, top, bottom }, hidden: !box.width && !box.height }]
      }
      return [item.key, box && { x: box.left + box.width * item.x, y: box.top + box.height * item.y, top: box.top, bottom: box.bottom, hidden: !box.width && !box.height }]
    })
    shade()
    const next = JSON.stringify(found)
    if (next === last) return
    last = next
    ready.then(() => say({ places: found }))
  }

  function send(method, ...args) {
    // Check the action in this frame before waiting for the host's message port.
    if ((method === 'download' || method === 'link') && !acted()) {
      return Promise.reject(Object.assign(Error('请点击作品中的操作按钮。'), { code: 'forbidden' }))
    }
    // Only what a person just did is recorded. A page that sets values while loading gets false.
    if (method === 'settle' && !acted()) return Promise.resolve(false)
    const id = ++sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Object.assign(Error('等待超时，请重试。'), { code: 'timeout' }))
      }, 20000)
      pending.set(id, { resolve, reject, timer })
      ready.then(() => {
        if (!pending.has(id)) return
        try { say({ id, method, args }) }
        catch {
          clearTimeout(timer)
          pending.delete(id)
          reject(Object.assign(Error('请检查输入。'), { code: 'invalid_command' }))
        }
      })
    })
  }

  function subscribe(collection, onChange) {
    if (typeof onChange !== 'function') throw TypeError('请选择回调函数。')
    if (!subscriptions.has(collection)) {
      subscriptions.set(collection, new Set())
      send('subscribe', collection).catch(console.warn)
    }
    const callbacks = subscriptions.get(collection)
    const callback = () => onChange()
    callbacks.add(callback)
    return () => {
      if (!callbacks.delete(callback) || callbacks.size) return
      subscriptions.delete(collection)
      send('unsubscribe', collection).catch(console.warn)
    }
  }

  // A browser frames the button last clicked as soon as any key goes down, even for a shortcut. The frame is for people
  // who move with the keyboard, so it waits for a key that moves. Fields keep theirs.
  const root = document.documentElement, calm = document.createElement('style')
  calm.textContent = '[data-inkflow-pointer] :focus-visible:not(input,textarea,select,[contenteditable]){outline:none!important}'
  addEventListener('pointerdown', () => {
    if (!calm.isConnected) root.append(calm)
    root.setAttribute('data-inkflow-pointer', '')
  }, true)
  addEventListener('keydown', event => { if (event.key === 'Tab' || event.key?.startsWith('Arrow')) root.removeAttribute('data-inkflow-pointer') }, true)

  // An iframe owns keyboard focus after a tap, so Escape never reaches the host.
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !event.isTrusted || event.isComposing || document.querySelector('dialog[open]')) return
    setTimeout(() => {
      if (!event.defaultPrevented) send('exitPresentation').catch(() => {})
    }, 0)
  })

  // ⌘K in the page asks for the command panel around it. Nothing goes along with the asking.
  addEventListener('keydown', event => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || !event.isTrusted || event.isComposing || event.key?.toLowerCase() !== 'k') return
    // Heard after the page's own listeners, so a page with its own use for these keys keeps them.
    addEventListener('keydown', last => {
      if (last !== event || event.defaultPrevented) return
      event.preventDefault()
      // The panel takes the keyboard. Coming back to the frame, it goes to what had it.
      const held = document.activeElement
      addEventListener('focus', () => held?.focus?.(), { once: true })
      send('commandPanel').catch(() => {})
    }, { once: true })
  }, true)

  window.inkflow = {
    demo,
    actor: () => send('actor'),
    data: {
      batch: commands => send('batch', commands),
      list: collection => send('list', collection),
      put: (collection, key, value, ifVersion) => send('put', collection, key, value, ifVersion),
      remove: (collection, key, ifVersion) => send('remove', collection, key, ifVersion),
      subscribe,
    },
    // Numbers a reviewer settled on. They survive a rewrite of the page and reach the agent with the review.
    values: { get: name => send('value', name), set: (name, value) => send('settle', name, value) },
    call: (name, input) => send('call', name, input),
    run: (path, input) => send('run', path, input),
    openPage: path => send('page', path),
    openLink: url => send('link',url),
    download: (filename, contents) => send('download',filename,contents),
  }
}
