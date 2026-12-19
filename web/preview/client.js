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
    call: (name, input) => send('call', name, input),
    run: (path, input) => send('run', path, input),
    openPage: path => send('page', path),
    openLink: url => send('link',url),
    download: (filename, contents) => send('download',filename,contents),
  }
}
