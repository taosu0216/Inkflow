import { byTime, calendarLine, type CalendarItem } from '../calendar'
import type { Project } from '../domain'
import { describeNative } from '../native'
import { moment } from '../transcript'
import { lookOf } from '../waiting'

/** A published work as plain content, for readers that fetch a page without running its scripts. */
type Part =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph' | 'quote'; text: string }
  | { type: 'item'; text: string; depth: number; mark: string }
  | { type: 'code'; text: string; language: string }
  | { type: 'table'; rows: string[][] }
type Fields = Record<string, any>
const limit = 200_000

export const escape = (text: string) => text.replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';')
const flat = (text: string) => text.replace(/\s+/g, ' ').trim()

function inline(value: unknown): string {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map((run: Fields) => run.break ? '\n' : run.choice
    ? run.choice.answer ?? '（待选：' + run.choice.options.join(' / ') + '）'
    : run.mention ? '@' + run.mention.name : run.work ? '《' + run.work.title + '》（/room/' + run.work.id + '）' : run.date ? run.date
    : run.cite ? '（来源：' + run.cite.title + (run.cite.href ? '，' + run.cite.href : '') + '）'
    : run.href ? run.text + '（' + run.href + '）' : run.text ?? '').join('')
}

function blocks(input: Fields[], depth = 0): Part[] {
  return input.flatMap((block): Part[] => {
    const text = inline(block.text)
    switch (block.type) {
      case 'heading': return [{ type: 'heading', level: block.level ?? 1, text }]
      case 'bullet': case 'number': case 'task':
        return [{ type: 'item', text, depth, mark: block.type === 'number' ? '1.' : block.type === 'task' ? block.checked ? '- [x]' : '- [ ]' : '-' },
          ...blocks(block.children ?? [], depth + 1)]
      case 'table': return [{ type: 'table', rows: block.rows.map((row: unknown[]) => row.map(cell => {
        const item = cell && typeof cell === 'object' && !Array.isArray(cell) ? cell as Fields : { text: cell }
        return flat(item.blocks ? blocks(item.blocks).map(part => 'text' in part ? part.text : '').join(' ') : inline(item.text))
      })) }]
      case 'code': return [{ type: 'code', text, language: block.language ?? '' }]
      case 'callout': case 'quote': return [{ type: 'quote', text: blocks(block.blocks).map(part => 'text' in part ? part.text : '').join('\n') }]
      case 'embed': return markup(block.html)
      case 'divider': case 'notes': return []
      case 'poll': return [{ type: 'heading', level: 4, text: inline(block.question) || '投票' },
        ...block.options.flatMap((option: Fields): Part[] => [{ type: 'item', depth: 0, mark: '-', text: inline(option.text) }, ...blocks(option.blocks ?? [], depth + 1)])]
      case 'calendar': return [{ type: 'heading', level: 4, text: '日历' },
        ...block.items.length ? [...block.items as CalendarItem[]].sort(byTime).map((item): Part => ({ type: 'item', depth: 0, mark: item.done ? '- [x]' : '- [ ]',
          text: calendarLine({ ...item, done: false }) + (item.who ? '（@' + item.who.name + (item.done ? '，已完成' : '') + '）' : item.done ? '（已完成）' : '') }))
          : [{ type: 'paragraph', text: '还没有待办。' } as Part]]
      case 'gallery': return [{ type: 'heading', level: 4, text: block.question },
        ...block.options.map((option: Fields): Part => ({ type: 'item', depth: 0, mark: '-', text: option.label + (block.recommend === option.id ? '（推荐）' : '') + [option.note, option.text].filter(Boolean).map(text => '。' + text).join('') }))]
      case 'check': return [{ type: 'item', depth: 0, mark: '-', text: block.claim + '（' + ({ person: '请人判断', agent: '助手已验证', gap: '没有验证' } as Fields)[block.by] + '）' + (block.reason ? '。' + block.reason : '') },
        ...block.evidence ? [{ type: 'code', language: '', text: block.evidence } as Part] : []]
      case 'records': return [...block.title ? [{ type: 'heading', level: 4, text: block.title } as Part] : [],
        { type: 'table', rows: [block.columns.map((column: Fields) => column.label), ...block.rows.map((row: Fields) => block.columns.map((column: Fields) => flat(String(row[column.id] ?? ''))))] }]
      case 'chart': return [...block.title ? [{ type: 'heading', level: 4, text: block.title + (block.unit ? '（' + block.unit + '）' : '') } as Part] : [],
        { type: 'table', rows: [['', ...block.series.map((item: Fields) => item.name)], ...block.x.map((label: string, index: number) => [label, ...block.series.map((item: Fields) => String(item.values[index] ?? ''))])] },
        ...block.note ? [{ type: 'paragraph', text: block.note } as Part] : []]
      case 'image': return [{ type: 'paragraph', text: '［图片：' + block.alt + '］' + (block.caption ?? '') }]
      case 'file': return [{ type: 'paragraph', text: '［文件：' + block.name + '］' + (block.caption ?? '') },
        ...(block.transcript ?? []).map((line: Fields): Part => ({ type: 'paragraph', text: moment(line.at) + ' ' + (line.who ? line.who + '：' : '') + line.text }))]
      case 'stats': return [...block.title ? [{ type: 'heading', level: 4, text: block.title } as Part] : [],
        ...block.items.map((item: Fields): Part => ({ type: 'item', depth: 0, mark: '-', text: item.label + '：' + item.value + (item.unit ?? '') + (item.change || item.note ? '（' + [item.change, item.note].filter(Boolean).join('，') + '）' : '') }))]
      // The answer belongs to whoever asks. A plain reader gets the question's name only.
      case 'live': return [{ type: 'paragraph', text: '［连接器数据：' + (block.title ?? block.connection) + '］' }]
      default: return [{ type: 'paragraph', text }]
    }
  })
}

/** A block as the lines of text someone would read in it. */
export const linesOf = (block: Fields): string[] => blocks([block]).flatMap(part => part.type === 'table' ? part.rows.map(row => row.join(' | '))
  : part.type === 'item' ? [(part.mark.includes('[') ? part.mark.includes('x') ? '☑ ' : '☐ ' : '') + part.text] : part.type === 'code' ? part.text.split('\n') : part.text.split('\n')).filter(line => line.trim())

function board(shapes: Fields[]): Part[] {
  const name = (id: string) => { const found = shapes.find(shape => shape.id === id); return flat(found?.text || found?.alt || '') || id }
  const items = (list: string[]): Part[] => list.map(text => ({ type: 'item', text, depth: 0, mark: '-' }))
  const words = shapes.filter(shape => (shape.text || shape.type === 'image') && !shape.from && !shape.to)
    .map(shape => shape.type === 'image' ? '［图片：' + flat(shape.alt || '图片') + '］' : flat(shape.text))
  const links = shapes.filter(shape => shape.from && shape.to).map(shape => name(shape.from) + ' → ' + name(shape.to) + (shape.text ? '（' + flat(shape.text) + '）' : ''))
  return [...words.length ? [{ type: 'heading', level: 2, text: '内容' } as Part, ...items(words)] : [],
    ...links.length ? [{ type: 'heading', level: 2, text: '连线' } as Part, ...items(links)] : []]
}

const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', hellip: '…', copy: '©', times: '×', rarr: '→' }
const decode = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (all, decimal, hex, name) => {
  const code = decimal ? Number(decimal) : hex ? parseInt(hex, 16) : 0
  return code ? code <= 0x10ffff ? String.fromCodePoint(code) : '' : named[name?.toLowerCase()] ?? all
})

/** Words only. Nothing from the author's markup reaches the page: every string is escaped again on output. */
function markup(source: string): Part[] {
  const parts: Part[] = []
  let kind = '', text = ''
  const flush = () => {
    const words = flat(decode(text))
    text = ''
    if (!words) return
    if (/^h[1-6]$/.test(kind)) parts.push({ type: 'heading', level: Number(kind[1]), text: words })
    else if (kind === 'li') parts.push({ type: 'item', text: words, depth: 0, mark: '-' })
    else parts.push({ type: 'paragraph', text: words })
  }
  // One pass, so broken or hostile markup costs no more than a well-formed page of the same length.
  const lower = source.toLowerCase()
  for (let at = 0; at < source.length;) {
    const open = source.indexOf('<', at)
    if (open < 0) { text += source.slice(at); break }
    text += source.slice(at, open)
    if (source.startsWith('<!--', open)) {
      const end = source.indexOf('-->', open + 4)
      if (end < 0) break
      at = end + 3
      continue
    }
    const close = source.indexOf('>', open)
    if (close < 0) break
    at = close + 1
    const tag = /^<(\/?)([a-z][a-z0-9]*)/i.exec(source.slice(open, Math.min(at, open + 32)))
    if (!tag) continue
    const name = tag[2].toLowerCase()
    if (!tag[1] && /^(?:script|style|template|svg|head|title|noscript)$/.test(name)) {
      const end = lower.indexOf('</' + name, at)
      if (end < 0) break
      at = end
      continue
    }
    if (/^(?:a|b|i|em|strong|span|small|code|mark|label|sub|sup|u|s|time|abbr|img|input|wbr)$/.test(name)) { text += ' '; continue }
    flush()
    kind = tag[1] ? '' : name
  }
  flush()
  return parts
}

function markdown(source: string): Part[] {
  const parts: Part[] = []
  let code: { type: 'code'; text: string; language: string } | undefined
  for (const line of source.split('\n')) {
    const fence = /^\s*```\s*(\S*)/.exec(line)
    if (fence) { if (code) { parts.push(code); code = undefined } else code = { type: 'code', text: '', language: fence[1] }; continue }
    if (code) { code.text += line + '\n'; continue }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line), item = /^(\s*)(?:[-*+]|\d+\.)\s+(.+)$/.exec(line)
    if (heading) parts.push({ type: 'heading', level: heading[1].length, text: heading[2] })
    else if (item) parts.push({ type: 'item', text: item[2], depth: Math.floor(item[1].length / 2), mark: '-' })
    else if (line.trim()) parts.push({ type: 'paragraph', text: line.trim() })
  }
  if (code) parts.push(code)
  return parts
}

export function readable(project: Project) {
  const { kind, files, title } = project
  let parts: Part[] = [], theme = ''
  if (kind === 'document' || kind === 'board') {
    const work = describeNative(project) as Fields
    theme = work.theme ?? ''
    parts = kind === 'document' ? blocks(work.blocks) : board(work.shapes)
  } else if (kind === 'html') parts = markup(files['index.html'])
  else if (kind === 'markdown') parts = markdown(files['index.md'])
  const summary = kind === 'html' ? files['index.html'].split('<', 400).find(tag => /^meta\s/i.test(tag) && /\bname=["']?description\b/i.test(tag.slice(0, 2000))) : undefined
  const description = summary && /\bcontent=(?:"([^"]*)"|'([^']*)')/i.exec(summary.slice(0, 2000))?.slice(1).find(Boolean)
  if (description) parts.unshift({ type: 'paragraph', text: flat(decode(description)) })
  // Interactive programs draw their words in the browser. Say so instead of returning an empty page.
  if (!parts.length) parts.push({ type: 'paragraph', text: '这是一件交互作品，内容在浏览器里运行后才会出现。请用能运行网页脚本的浏览器打开。' })
  if (parts[0].type !== 'heading' || parts[0].level !== 1) parts.unshift({ type: 'heading', level: 1, text: title })
  const first = parts.find(part => part.type === 'paragraph' || part.type === 'item') as { text: string } | undefined
  return { title, look: lookOf(kind, theme), open: true, description: flat(first?.text ?? title).slice(0, 160), html: toHtml(parts), markdown: toMarkdown(parts) }
}

function toHtml(parts: Part[]) {
  let output = '', list = false
  for (const part of parts) {
    if (output.length > limit) break
    if (list !== (part.type === 'item')) { list = !list; output += list ? '<ul>' : '</ul>' }
    if (part.type === 'heading') output += `<h${part.level}>${escape(flat(part.text))}</h${part.level}>`
    else if (part.type === 'item') output += '<li>' + escape(part.text) + '</li>'
    else if (part.type === 'table') output += '<table>' + part.rows.map((row, index) => '<tr>' + row.map(cell => index ? '<td>' + escape(cell) + '</td>' : '<th>' + escape(cell) + '</th>').join('') + '</tr>').join('') + '</table>'
    else if (part.type === 'code') output += '<pre><code>' + escape(part.text) + '</code></pre>'
    else output += part.type === 'quote' ? '<blockquote>' + escape(part.text) + '</blockquote>' : '<p>' + escape(part.text) + '</p>'
  }
  return output + (list ? '</ul>' : '')
}

function toMarkdown(parts: Part[]) {
  let output = '', previous = ''
  for (const part of parts) {
    if (output.length > limit) break
    output += previous && !(previous === 'item' && part.type === 'item') ? '\n' : ''
    if (part.type === 'heading') output += '#'.repeat(part.level) + ' ' + flat(part.text) + '\n'
    else if (part.type === 'item') output += '  '.repeat(part.depth) + part.mark + ' ' + part.text.replace(/\n/g, ' ') + '\n'
    else if (part.type === 'table') output += part.rows.map((row, index) => '| ' + row.map(cell => cell.replaceAll('|', '\\|')).join(' | ') + ' |\n' + (index ? '' : '|' + ' --- |'.repeat(row.length) + '\n')).join('')
    else if (part.type === 'code') output += '```' + part.language + '\n' + part.text.replace(/\n?$/, '\n') + '```\n'
    else if (part.type === 'quote') output += part.text.split('\n').map(line => '> ' + line).join('\n') + '\n'
    else output += part.text + '\n'
    previous = part.type
  }
  return output
}
