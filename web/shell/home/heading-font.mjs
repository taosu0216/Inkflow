// The headings of the front page and of /new use Noto Serif SC Black (思源宋体, SIL Open Font License), and the site serves only the characters they need.
// Run this after changing a heading: node web/shell/home/heading-font.mjs
import { writeFileSync } from 'node:fs'
import { home } from './markup.mjs'
const text = '开一张新的' + [...home().matchAll(/<(h[12])\b[^>]*>([\s\S]*?)<\/\1>/g)].map(m => m[2].replace(/<[^>]+>|&\w+;/g, '')).join('')
const letters = [...new Set(text + 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789，。、《》 ')].sort().join('')
const css = await (await fetch('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@900&text=' + encodeURIComponent(letters), { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' } })).text()
const font = Buffer.from(await (await fetch(/url\(([^)]+)\) format\('woff2'\)/.exec(css)[1])).arrayBuffer())
writeFileSync(new URL('../../../public/home/fonts/heading.woff2', import.meta.url), font)
console.log(`${letters.length} characters, ${(font.length / 1024).toFixed(1)} KB`)
