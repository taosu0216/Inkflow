// Injected as text inside the sandbox. All host state stays on the other side of the port.
function connectInkflow(demo) {
  const pending = new Map()
  const subscriptions = new Map()
  let sequence = 0
  const ready = new Promise(resolve => {
    function receive(event) {
      if (event.source !== window.parent || event.data !== 'inkflow:ready' || !event.ports[0]) return
      removeEventListener('message', receive)
      const port = event.ports[0]
      port.onmessage = ({ data }) => {
        if (data.place) { places(port, data.place); return }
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
      resolve(port)
    }
    addEventListener('message', receive)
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
  function places(port, { capture, watch, reveal }) {
    if (capture) {
      const node = document.elementFromPoint(capture.x, capture.y), box = node && node.getBoundingClientRect()
      const part = (value, start, size) => size ? Math.max(0, Math.min(1, (value - start) / size)) : 0
      const selector = node && describe(node)
      port.postMessage({ captured: capture.id, value: node && selector.length <= 220
        ? { selector, text: words(node), x: part(capture.x, box.left, box.width), y: part(capture.y, box.top, box.height) } : null })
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
      return [item.key, box && { x: box.left + box.width * item.x, y: box.top + box.height * item.y, hidden: !box.width && !box.height }]
    })
    const next = JSON.stringify(found)
    if (next === last) return
    last = next
    ready.then(port => port.postMessage({ places: found }))
  }

  function send(method, ...args) {
    // Check the action in this frame before waiting for the host's message port.
    if ((method === 'download' || method === 'link') && !navigator.userActivation?.isActive) {
      return Promise.reject(Object.assign(Error('请点击作品中的操作按钮。'), { code: 'forbidden' }))
    }
    const id = ++sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Object.assign(Error('等待超时，请重试。'), { code: 'timeout' }))
      }, 20000)
      pending.set(id, { resolve, reject, timer })
      ready.then(port => {
        if (!pending.has(id)) return
        try { port.postMessage({ id, method, args }) }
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
