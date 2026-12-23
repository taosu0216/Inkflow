import { Marked } from 'marked'
import type { Project } from '../../src/domain'
import {prelude,requireEntry} from './prelude'

export function compileMarkdown({files}:Project,_runtime='',demo=true) {
  const frame = (html:string,scripts:boolean) => ({html:prelude(scripts,demo)+html,scripts})
  let interactive = false
  const markdown = new Marked({
    renderer: {
      html({ text }) { return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;') },
      link({ tokens }) { return this.parser.parseInline(tokens) },
      code({ lang, text }) {
        const path = text.trim().replace(/^\.\//, '')
        if (lang !== 'inkflow' || !/\.html$/i.test(path) || !Object.hasOwn(files, path) ||
            path.split('/').some(segment => !/^[\w.-]+$/.test(segment) || ['.', '..'].includes(segment))) return false
        interactive = true
        return `<div class="inkflow-embed">${files[path]}</div>`
      },
    },
  })
  const content = markdown.parse(requireEntry(files, 'index.md'), { async: false })
  // A draft carries the script that tells which words were chosen, so an article can be commented on too.
  return frame(`<style>
    body{max-width:720px;margin:auto;padding:6%;font:16px/1.8 system-ui;color:#242823;overflow-wrap:anywhere}
    h1,h2,h3{line-height:1.25;letter-spacing:-.025em}h2{margin-top:1.7em}
    pre,code{background:#f4f5f2;border-radius:5px;padding:.18em .35em}pre{padding:1em;overflow:auto}
    blockquote{margin-left:0;border-left:3px solid #80ae98;padding-left:1em;color:#536058}
    img{max-width:100%}table{border-collapse:collapse}th,td{padding:.5em;border:1px solid #ddd}
  </style><body>${content}</body>`, interactive || demo)
}
