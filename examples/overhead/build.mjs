// Builds the two web works and the document. The front page draws from the same files, so both always match.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import { home } from '../../web/shell/home/markup.mjs'

const here = path => new URL(path, import.meta.url)
const shared = path => new URL('../../web/shell/home/' + path, import.meta.url)
const site = path => new URL('../../public/home/' + path, import.meta.url)
const bundle = async entry => {
  const result = await build({ entryPoints: [here(entry).pathname], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', loader: { '.bin': 'base64' } })
  return result.outputFiles[0].text
}
const face = (family, file) => `@font-face { font-family: '${family}'; src: url(${file}) format('woff2')${file === 'text.woff2' ? '; font-weight: 100 900' : ''} }\n`
const fonts = face('Ink Display', 'display.woff2') + face('Ink Serif', 'serif.woff2') + face('Hanken Grotesk Variable', 'text.woff2')

// The workspace is the one on the front page, with its pictures next to it.
const front = home(), start = front.indexOf('<div class="ade" '), end = '</footer></div>'
const workspace = front.slice(start, front.indexOf(end, start) + end.length)
const pictures = [...new Set([...workspace.matchAll(/\/home\/((?:agents|people)\/[\w.]+)/g)].map(([, path]) => path))]

for (const [name, html, css] of [
  ['page', readFileSync(here('page/src/index.html'), 'utf8'), fonts + readFileSync(here('page/src/style.css'), 'utf8')],
  ['workspace', `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>三个 agent 一起做《头顶》</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<div class="ade-host">${workspace.replace(/\/home\/(?:agents|people)\//g, '')}</div>
<script src="app.js"></script>
</body>
</html>
`, fonts + readFileSync(shared('ade.css'), 'utf8') + readFileSync(here('workspace/src/style.css'), 'utf8')],
]) {
  const out = name + '/dist/'
  mkdirSync(here(out), { recursive: true })
  writeFileSync(here(out + 'index.html'), html)
  writeFileSync(here(out + 'style.css'), css)
  writeFileSync(here(out + 'app.js'), await bundle(name + '/src/app.js'))
  for (const file of ['day.webp', 'aux.webp']) copyFileSync(shared(file), here(out + file))
  for (const file of ['display', 'serif']) copyFileSync(site('fonts/' + file + '.woff2'), here(out + file + '.woff2'))
  copyFileSync(new URL('../../node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2', import.meta.url), here(out + 'text.woff2'))
}
for (const path of pictures) copyFileSync(site(path), here('workspace/dist/' + path.split('/')[1]))

const document = JSON.parse(readFileSync(here('document/document.json'), 'utf8')), chart = await bundle('document/chart.js')
for (const block of document.blocks) if (block.type === 'embed') block.html = readFileSync(here(block.html), 'utf8').replace('@@SCRIPT@@', () => chart.replaceAll('</script', '<\\/script'))
mkdirSync(here('document/dist'), { recursive: true })
writeFileSync(here('document/dist/document.json'), JSON.stringify(document))
