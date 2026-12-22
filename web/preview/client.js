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
    if (data.inspect) { (inspect ??= inspector?.(message => say({ inspected: message }), describe))?.(data.inspect); return }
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
  const watched = new Map()
  let watching = false, scheduled = false, last = ''
  function places({ capture, watch, reveal }) {
    if (capture) {
      const node = document.elementFromPoint(capture.x, capture.y), box = node && node.getBoundingClientRect()
      const part = (value, start, size) => size ? Math.max(0, Math.min(1, (value - start) / size)) : 0
      const selector = node && describe(node)
      // A press on the empty part of a container would otherwise quote everything inside it.
      const said = node && (!node.children.length || [...node.childNodes].some(child => child.nodeType === 3 && child.textContent.trim()))
      say({ captured: capture.id, value: node && selector.length <= 220
        ? { selector, text: said ? words(node) : '', x: part(capture.x, box.left, box.width), y: part(capture.y, box.top, box.height) } : null })
      return
    }
    if (reveal) { find(reveal)?.scrollIntoView({ block: 'center' }); report(); return }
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
      const node = find(item), box = node && node.getBoundingClientRect()
      return [item.key, box && { x: box.left + box.width * item.x, y: box.top + box.height * item.y, top: box.top, bottom: box.bottom, hidden: !box.width && !box.height }]
    })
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
