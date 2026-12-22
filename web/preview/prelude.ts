import type { Project } from '../../src/domain'
import client from './client.js?raw'

const guard = `<script>
function showError(error) {
  const box = document.createElement('pre')
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:auto;padding:24px;margin:0;white-space:pre-wrap;background:#fff6f3;color:#922c22'
  box.textContent = '预览出错\\n\\n' + String(error)
  document.documentElement.append(box)
}
addEventListener('error', event => showError(event.message))
addEventListener('unhandledrejection', event => showError(event.reason))
for (const type of ['click', 'auxclick']) {
  addEventListener(type, event => {
    const link = event.target.closest?.('a,area')
    const href = link?.getAttribute('href')?.trim()
    if (!link || href?.startsWith('#')) return
    event.preventDefault()
    if (event.isTrusted && /^https:/i.test(href)) window.inkflow.openLink(href).catch(()=>{})
  }, true)
}
addEventListener('submit', event => {
  const method = event.submitter?.getAttribute('formmethod') || event.target.getAttribute('method')
  if (method?.toLowerCase() !== 'dialog') event.preventDefault()
})
</script>`

export function prelude(script: boolean, demo: boolean, bundle = false, inspector = '') {
  // allow-forms enables validation and submit handlers. The CSP still prevents
  // a native navigation, including form.submit() which skips the submit event.
  const csp = [
    "default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
    "style-src 'unsafe-inline' data:", "img-src data: blob:", "font-src data:", "media-src data: blob:",
    script ? "script-src 'unsafe-inline'" + (bundle?" data: blob:":"") : "script-src 'none'",
  ].join('; ')
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
    <meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1">
    ${script ? guard + '<script>' + client + '\n' + inspector + '\nconnectInkflow(' + demo + (inspector ? ', inspectInkflow' : '') + ')</script>' : ''}`
}

export function requireEntry(files: Project['files'], path: string) {
  if (!Object.hasOwn(files, path)) throw Error('缺少入口文件 · ' + path)
  return files[path]!
}

export function compileHtml({files}:Project,_runtime='',demo=true) {
  return {html:prelude(true,demo)+requireEntry(files,'index.html'),scripts:true}
}

/** A draft that may be edited also answers questions about its elements. Public pages never carry that script. */
export function compileEditable({files}:Project,inspector='') {
  return {html:prelude(true,true,false,inspector)+requireEntry(files,'index.html'),scripts:true}
}

/** The same for a page compiled elsewhere: only what opens it changes. */
export function inspectable({html,scripts}:{html:string;scripts:boolean},inspector:string) {
  return {html:prelude(scripts,true,false,inspector)+html.slice(prelude(scripts,true).length),scripts}
}
