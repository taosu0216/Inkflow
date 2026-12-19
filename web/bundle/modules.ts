import { parse } from 'es-module-lexer/js'
import type { Unzipped } from 'fflate'
import { RequestError } from '../../sdk/client'

const media: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml',
  webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp', apng: 'image/apng',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm',
}
const decoder = new TextDecoder()
const encode = (type: string, bytes: Uint8Array) => {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return 'data:' + type + ';base64,' + btoa(binary)
}

export function resolveFile(files: Unzipped, input: string, from: string) {
  if (!input || input.startsWith('#') || /^(?:[a-z][\w+.-]*:|\/\/)|\\/i.test(input)) return
  try {
    const url = new URL(input, 'https://bundle.invalid/' + from.slice(5))
    if (url.origin !== 'https://bundle.invalid') return
    const path = 'dist' + decodeURIComponent(url.pathname)
    const resolved = path.endsWith('/') ? path + 'index.html' : path
    if (Object.hasOwn(files, resolved)) return resolved
  } catch { /* A malformed URL cannot identify a bundled file. */ }
}

const moduleId = (path: string) => 'inkflow/' + encodeURIComponent(path.slice(5)).replaceAll('%2F', '/')
const javascript = /\.[cm]?js$/i
const assetRef = /(["'`])((?:\.{0,2}\/)?[\w@.() +%~-][\w@.() +%/~?-]*\.(?:avif|bmp|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|mp[34]|webm|wav|ogg)(?:\?[\w.%=&+~-]*)?(?:#[\w.-]+)?)\1/gi

export function prepareResources(files: Unzipped) {
  const cache = new Map<string, string>()
  const imports: Record<string, string> = {}
  let generated = 0
  const guard = (text: string) => {
    generated += text.length
    if (generated > 48 * 1024 * 1024) throw new RequestError(413, '页面资源过大。请减少重复引用的大文件。')
    return text
  }
  const resolve = (url: string, from: string) => resolveFile(files, url, from)
  function fileUrl(path: string) {
    const extension = path.split('.').pop()!.toLowerCase()
    if (!Object.hasOwn(media, extension)) return
    if (!cache.has(path)) cache.set(path, encode(media[extension], files[path]))
    return cache.get(path)!
  }
  function asset(url: string, from: string) {
    const path = resolve(url, from)
    const value = path && fileUrl(path)
    if (!value) return url
    const hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''
    return guard(value + hash)
  }

  function mediaUrls() {
    const urls: Record<string, string> = {}
    for (const path of Object.keys(files)) {
      if (!path.startsWith('dist/')) continue
      const value = fileUrl(path)
      if (value) urls[path.slice(4)] = guard(value)
    }
    return urls
  }

  const cssStack = new Set<string>()
  function style(text: string, path: string): string {
    return text.replace(/@import\s+(?:url\(\s*)?["']?([^"'\s;)]+)["']?\s*\)?\s*;/gi, (statement, url) => {
      const file = resolve(url, path)
      return file?.endsWith('.css') ? css(file) : statement
    }).replace(/url\(\s*(?:(["'])(.*?)\1|([^'")]*))\s*\)/gi, (original, _quote, quoted, raw) => {
      const url = quoted ?? raw.trim()
      const converted = asset(url, path)
      return converted === url ? original : 'url("' + converted + '")'
    })
  }
  function css(path: string): string {
    if (cssStack.has(path)) return ''
    cssStack.add(path)
    const content = guard(style(decoder.decode(files[path]), path))
    cssStack.delete(path)
    return content
  }

  // Use an import map so a module can refer to another module, including a
  // circular import, without embedding its entire dependency tree in a URL.
  function script(text: string, path: string) {
    const [specifiers] = parse(text, path)
    let start = 0
    const parts: string[] = []
    for (const ref of specifiers) {
      // Relative Vite builds pass import.meta.url to new URL() for lazy chunks.
      // A data URI cannot be a base URL, so give the module a virtual location.
      if (ref.d === -2 && /^\.url\b/.test(text.slice(ref.e, ref.e + 5))) {
        parts.push(text.slice(start, ref.s), JSON.stringify('https://bundle.invalid/' + path.slice(5)))
        start = ref.e + 4
        continue
      }
      if (!ref.n) continue
      const dependency = resolve(ref.n, path)
      if (!dependency || !javascript.test(dependency)) continue
      parts.push(text.slice(start, ref.s), ref.d === -1 ? moduleId(dependency) : JSON.stringify(moduleId(dependency)))
      start = ref.e
    }
    parts.push(text.slice(start))
    return parts.join('').replace(assetRef, (original, quote, url) => {
      const converted = asset(url, path)
      // The match may sit inside HTML in a script string. Preserve its delimiter.
      return converted === url ? original : quote + converted + quote
    })
  }

  for (const path of Object.keys(files)) {
    if (!path.startsWith('dist/') || !javascript.test(path)) continue
    const source = script(decoder.decode(files[path]), path)
    imports[moduleId(path)] = guard(encode('text/javascript', new TextEncoder().encode(source)))
  }
  return { imports, css, style, script, asset, mediaUrls, resolve, moduleUrl: (path: string) => imports[moduleId(path)] }
}
