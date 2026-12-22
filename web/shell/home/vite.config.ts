import { defineConfig, type Plugin } from 'vite'

/** The front page asks for its scripts, layout and pictures at once instead of one after another. src/mcp/discovery.ts puts this list into that page only. */
const front: Plugin = {
  name: 'front-page',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      if (!bundle) return
      const files = Object.values(bundle), scripts = new Set<string>()
      const chunk = (test: (id: string) => boolean) => files.find(file => file.type === 'chunk' && Object.keys(file.modules).some(test))
      const add = (name = '') => {
        const file = bundle[name]
        if (file?.type !== 'chunk' || file.isEntry || scripts.has(name)) return
        scripts.add(name)
        file.imports.forEach(add)
      }
      add(chunk(id => id.endsWith('/web/shell/home/index.js'))?.fileName)
      const sheet = bundle[/<link rel="stylesheet"[^>]* href="\/([^"]+)"/.exec(html)?.[1] ?? '']
      if (!scripts.size || sheet?.type !== 'asset') throw Error('找不到首页要提前下载的文件')
      const picture = (name: string, media = '') => {
        const file = files.find(file => file.type === 'asset' && file.originalFileNames.some(from => from.endsWith('/home/' + name)))
        if (!file) throw Error('找不到首页的图片 ' + name)
        return `<link rel="preload" as="fetch" href="/${file.fileName}" fetchpriority="low"${media && ` media="(${media}-width:76${media === 'min' ? 1 : 0}px)"`} crossorigin>`
      }
      return html.replace('</head>', () => '<!--front<style>' + sheet.source + '</style>' + [...scripts].map(name => `<link rel="modulepreload" crossorigin href="/${name}">`).join('') +
        picture('orbits.bin') + picture('day.webp', 'min') + picture('aux.webp', 'min') + picture('day-small.webp', 'max') + picture('aux-small.webp', 'max') + '--></head>')
    },
  },
}

export default defineConfig({ plugins: [front] })
