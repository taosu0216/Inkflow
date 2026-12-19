import { transform } from 'sucrase'
import type { Project } from '../src/domain'
import {compileHtml,prelude,requireEntry} from './preview/prelude'
import {compileMarkdown} from './preview/markdown'

function compileModule(path: string, source: string) {
  try {
    const { code } = transform(source, {
      filePath: path, transforms: ['typescript', 'jsx', 'imports'], jsxRuntime: 'automatic', production: true,
    })
    return `[${JSON.stringify(path)}]: function(module, exports, require){\n${code}\n}`
  } catch (error) {
    throw Error(path + ' · ' + String(error))
  }
}

export function compileProject(project: Project, runtime = '', demo = true) {
  const {kind,files}=project
  const frame = (html: string, scripts = true) => ({ html: prelude(scripts, demo) + html, scripts })
  if(kind==='html')return compileHtml(project,runtime,demo)
  if(kind==='markdown')return compileMarkdown(project,runtime,demo)
  requireEntry(files, 'main.tsx')
  const modules = Object.entries(files)
    .filter(([name]) => /\.[jt]sx?$/.test(name))
    .map(([name, source]) => compileModule(name, source))
  const script = `${runtime}\n;window.mount({${modules.join(',\n')}})`
    .replace(/<(?=\/script|!--)/gi, '\\x3c')
  const css = (files['styles.css'] ?? '').replace(/<(?=\/style)/gi, '\\3c ')
  return frame(`<style>${css}</style><div id="root"></div><script>${script}</script>`)
}
