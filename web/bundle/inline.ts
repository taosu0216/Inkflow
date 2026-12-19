import type { Unzipped } from 'fflate'
import { RequestError } from '../../sdk/client'
import { prepareResources } from './modules'

// A data: page has no HTTP base URL. Resolve media and deferred Vite styles
// inside the frame without exposing the ZIP's source code or any host state.
function runtimeAssets(files: Unzipped, page: string, resources: ReturnType<typeof prepareResources>, linked: Set<string>) {
  const styles: Record<string, string> = {}
  for (const path of Object.keys(files)) {
    if (path.startsWith('dist/') && path.endsWith('.css')) styles[path.slice(4)] = linked.has(path) ? '' : resources.css(path)
  }
  const safe = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c')
  return String.raw`(() => {
    const media = ${safe(resources.mediaUrls())}
    const styles = ${safe(styles)}
    const base = ${safe('https://bundle.invalid/' + page.slice(5))}
    let imports
    function resolve(path, link) {
      if (!path || /^(?:data:|blob:|\/\/|#)|\\/i.test(path)) return
      try {
        const url = new URL(path, base)
        if (url.origin !== 'https://bundle.invalid') return
        const key = decodeURIComponent(url.pathname)
        if (media[key]) return media[key] + url.hash
        if (!link) return
        if (styles[key] !== undefined) return 'data:text/css;charset=utf-8,' + encodeURIComponent(styles[key]) + url.hash
        if (/\.[cm]?js$/i.test(key)) {
          imports ??= JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports
          return imports['inkflow/' + encodeURIComponent(key.slice(1)).replaceAll('%2F', '/')]
        }
      } catch {}
    }
    const asset = path => resolve(path, false) ?? path
    const link = path => resolve(path, true) ?? path
    window.inkflow.asset = asset

    // Preloaders can start on assignment, before insertion or observer delivery.
    function intercept(proto, key, convert) {
      const original = Object.getOwnPropertyDescriptor(proto, key)
      if (!original?.set || !original.configurable) return
      Object.defineProperty(proto, key, { ...original, set(value) { original.set.call(this, convert(String(value))) } })
    }
    intercept(HTMLLinkElement.prototype, 'href', link)
    if (!Object.keys(media).length && !Object.keys(styles).length) return
    intercept(HTMLImageElement.prototype, 'src', asset)

    function style(text) {
      return text.replace(/url\(\s*(?:(["'])(.*?)\1|([^'")]*))\s*\)/gi, (original, quote, quoted, raw) => {
        const value = resolve(quoted ?? raw.trim(), false)
        return value ? 'url("' + value + '")' : original
      })
    }
    function update(node) {
      function attr(key, convert) {
        const before = node.getAttribute(key)
        if (!before) return
        const value = convert(before)
        if (value !== before) node.setAttribute(key, value)
      }
      if (node.matches('img, source, audio, video, input')) attr('src', asset)
      if (node.matches('video')) attr('poster', asset)
      if (node.matches('use, image')) attr('href', asset)
      if (node.matches('link')) attr('href', link)
      attr('srcset', text => text.includes('data:') ? text : text.replace(/(^|,\s*)([^\s,]+)/g,
        (_, prefix, path) => prefix + asset(path)))
      attr('style', style)
      if (node.matches('style')) {
        const value = style(node.textContent)
        if (value !== node.textContent) node.textContent = value
      }
    }
    const attributes = ['src','srcset','poster','href','style']
    const selector = '[src],[srcset],[poster],[href],[style],style'
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes' || record.target.nodeName === 'STYLE') update(record.target)
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue
          if (node.matches(selector)) update(node)
          node.querySelectorAll(selector).forEach(update)
        }
      }
    }).observe(document, {childList: true, subtree: true, attributeFilter: attributes})
  })();`
}

export function bundlePage(files: Unzipped, page: string) {
  const resources = prepareResources(files)
  // The detached document has no browsing context. Do not run package code or
  // insert package markup into the application document.
  const doc = document.implementation.createHTMLDocument('')
  doc.documentElement.innerHTML = new TextDecoder().decode(files[page])
  doc.querySelectorAll('base,meta[http-equiv],link[rel="modulepreload"],link[rel="preload"],script[type="importmap"]')
    .forEach(node => node.remove())

  for (const node of doc.querySelectorAll('script')) {
    const src = node.getAttribute('src')
    if (!src) {
      if (node.type === 'module' || !node.type || /javascript/.test(node.type)) {
        node.textContent = resources.script(node.textContent ?? '', page)
      }
      continue
    }
    if (src.startsWith('data:')) continue
    const file = resources.resolve(src, page)
    if (!file || !resources.moduleUrl(file)) throw new RequestError(400, '页面引用的脚本不在作品包中。请检查编译后的文件路径。')
    node.removeAttribute('integrity')
    node.removeAttribute('crossorigin')
    node.src = resources.moduleUrl(file)
  }
  for (const node of doc.querySelectorAll('style')) {
    node.textContent = resources.style(node.textContent || '', page).replace(/<\/style/gi, '<\\/style')
  }
  const linked = new Set<string>()
  for (const node of doc.querySelectorAll('link[rel="stylesheet"]')) {
    const file = resources.resolve(node.getAttribute('href') ?? '', page)
    if (!file?.endsWith('.css')) continue
    linked.add(file)
    const style = doc.createElement('style')
    style.media = node.getAttribute('media') || 'all'
    style.textContent = resources.css(file).replace(/<\/style/gi, '<\\/style')
    node.replaceWith(style)
  }
  for (const node of doc.querySelectorAll('[src]:not(script),[poster],[style],[srcset],use[href],image[href],link[rel="icon"]')) {
    for (const key of ['src', 'poster', 'href']) {
      const attr = node.getAttribute(key)
      if (attr) node.setAttribute(key, resources.asset(attr, page))
    }
    const style = node.getAttribute('style')
    if (style) node.setAttribute('style', resources.style(style, page))
    const set = node.getAttribute('srcset')
    if (set && !set.includes('data:')) node.setAttribute('srcset', set.split(',').map(item => {
      const [src, ...size] = item.trim().split(/\s+/)
      return [resources.asset(src, page), ...size].join(' ')
    }).join(', '))
  }
  for (const anchor of doc.querySelectorAll('a[href],area[href]')) {
    const path = resources.resolve(anchor.getAttribute('href') || '', page)
    if (!path?.endsWith('.html')) continue
    anchor.removeAttribute('target')
    anchor.setAttribute('href', '#')
    anchor.setAttribute('data-inkflow-page', '/' + path.slice(5))
  }

  const map = doc.createElement('script')
  map.type = 'importmap'
  map.textContent = JSON.stringify({ imports: resources.imports }).replaceAll('<', '\\u003c')
  const route = doc.createElement('script')
  route.textContent = runtimeAssets(files, page, resources, linked) + `document.addEventListener('click', event => {
    const link = event.target.closest?.('[data-inkflow-page]')
    if (!link || event.defaultPrevented) return
    event.preventDefault()
    window.inkflow.openPage(link.getAttribute('data-inkflow-page'))
  })`
  doc.head.insertBefore(route, doc.head.firstChild)
  doc.head.insertBefore(map, route)
  return doc.documentElement.outerHTML
}
