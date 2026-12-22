import { allowedStyle } from '../../src/edit'
import { hash } from './hash'
import { scan, type Scan, type Tag } from './scan'
import { changed, type Item } from './trials'

/** What could be written into the source, and why the rest was left alone. Nothing is ever guessed. */
export type Written = { html: string; saved: string[]; refused: Record<string, string> }
type Splice = { start: number; end: number; text: string }

const reasons = {
  missing: '源码里没有这个元素，可能是脚本生成的',
  unclear: '源码里分不清是哪一个',
  words: '文字和源码对不上，可能是脚本改过',
}
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()
const unread = 'script,style,noscript,template'

/** The same short reading of an element's words that the page makes, so the two can be compared. */
function said(el: Element) {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let text = ''
  while (text.length < 200 && walker.nextNode()) if (!walker.currentNode.parentElement!.closest(unread)) text += walker.currentNode.nodeValue + ' '
  return tidy(text).slice(0, 80)
}
const pieces = (el: Element) => [...el.childNodes].filter(node => node.nodeType === 3 && node.nodeValue!.trim()) as Text[]

/** Follows the path the page reported, and gives up wherever the source could mean more than one element. */
function locate(doc: Document, item: Item): Element | string {
  let at: Element = doc.body, exact = true
  // Ids, classes, addresses and old words are compared by their fingerprints.
  for (const [tag, index, count, id, classes] of item.trail) {
    const same: Element[] = [...at.children].filter(child => child.localName === tag)
    // Scripts may add or remove siblings. Then only an id or the classes can still say which one it was.
    exact = same.length === count
    const fitting = exact ? same.slice(index, index + 1) : same.filter(child => id ? hash(child.id) === id : hash(child.getAttribute('class') ?? '') === classes)
    if (fitting.length !== 1) return fitting.length ? reasons.unclear : reasons.missing
    if (fitting[0]!.id && hash(fitting[0]!.id) !== id) return reasons.unclear
    at = fitting[0]!
  }
  if (!item.trail.length) return reasons.missing
  if (said(at) !== item.said) return reasons.words
  const link = (at.getAttribute('src') ?? at.getAttribute('href') ?? '').slice(0, 300)
  if (hash(link) !== item.link) return reasons.unclear
  // With neither words nor an address to check, the classes have to agree too.
  if (!item.said && !item.link && hash(at.getAttribute('class') ?? '') !== item.trail.at(-1)![4]) return reasons.unclear
  return at
}

/** Matches the elements built the same way as this one, as the page counted them. */
function alike(el: Element, depth = 4): string | undefined {
  const name = el.localName
  if (!/^[a-z][a-z\d-]*$/.test(name)) return
  const classes = el.getAttribute('class')?.trim()
  if (classes) {
    const written = new Set([...el.ownerDocument.getElementsByTagName(name)].map(item => item.getAttribute('class') ?? '').filter(value => value.trim() === classes))
    return [...written].map(value => name + '[class="' + CSS.escape(value) + '"]').join(',')
  }
  const parent = el.parentElement
  if (!parent || parent === el.ownerDocument.body || !depth) return
  const above = alike(parent, depth - 1)
  const nth = ':nth-child(' + ([...parent.children].indexOf(el) + 1) + ')'
  return above?.split(',').map(selector => selector + '>' + name + nth).join(',')
}

// A semicolon inside quotes, brackets or an entity does not end a declaration.
function declarations(text: string) {
  const parts: string[] = []
  let from = 0, depth = 0, quote = ''
  for (const match of text.matchAll(/&(#\d+|#x[\da-f]+|[a-z]+);|["'();]/gi)) {
    let mark = match[0]
    if (mark === '&quot;' || mark === '&#34;') mark = '"'
    if (mark === '&#39;' || mark === '&apos;') mark = "'"
    if (quote) { if (mark === quote) quote = ''; continue }
    if (mark === '"' || mark === "'") quote = mark
    else if (mark === '(') depth++
    else if (mark === ')') depth--
    else if (mark === ';' && !depth) { parts.push(text.slice(from, match.index)); from = match.index + 1 }
  }
  parts.push(text.slice(from))
  return parts.filter(part => part.trim())
}
const nameOf = (declaration: string) => declaration.slice(0, declaration.indexOf(':')).trim().toLowerCase()

/** The element's own style attribute, with these values added and everything else as it was. */
function inline(source: string, tag: Tag, values: [string, string][], important: (property: string) => boolean): Splice {
  const attribute = tag.attributes.find(item => item.name === 'style')
  const value = attribute?.value
  const kept = value ? declarations(source.slice(value.start, value.end)) : []
  const added = values.map(([property, next]) => {
    const was = kept.some(part => nameOf(part) === property && /!\s*important/i.test(part))
    return property + ':' + next + (was || important(property) ? '!important' : '')
  })
  const text = [...kept.filter(part => !values.some(([property]) => property === nameOf(part))), ...added].join(';')
  if (value) return { start: value.start, end: value.end, text: value.quote ? text : '"' + text.replace(/"/g, '&quot;') + '"' }
  if (attribute) return { start: attribute.end, end: attribute.end, text: '="' + text + '"' }
  return { start: tag.close, end: tag.close, text: (/\s/.test(source[tag.close - 1]!) ? '' : ' ') + 'style="' + text + '"' }
}

// Values for every element alike live in one style element of their own, a rule to a line.
const block = 'data-inkflow-edit'
function rules(text: string) {
  const list = new Map<string, Map<string, string>>(), other: string[] = []
  for (const line of text.split('\n').filter(line => line.trim())) {
    const rule = /^([^{}]+)\{([^{}]*)\}$/.exec(line.trim())
    if (rule) list.set(rule[1]!, new Map(declarations(rule[2]!).map(part => [nameOf(part), part.slice(part.indexOf(':') + 1).trim()])))
    else other.push(line)
  }
  return { list, other }
}

/** Whether the page's own sheets insist on this property, so an ordinary value would lose to them. */
function insisted(doc: Document, property: string) {
  const short = property.split('-')[0]!
  const names = [...new Set([property, short, property.endsWith('gap') ? 'gap' : property])].join('|')
  const pattern = new RegExp('(^|[;{\\s])(' + names + ')\\s*:[^;{}]*!\\s*important', 'i')
  return [...doc.querySelectorAll('style:not([' + block + '])')].some(sheet => pattern.test(sheet.textContent!))
}

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function writeInto(source: string, items: Item[]): Written {
  const found = scan(source)
  const mark = 'if' + Math.random().toString(36).slice(2, 8)
  const doc = parse(marked(source, found, mark))
  const refused: Record<string, string> = {}, saved: string[] = [], splices: Splice[] = []
  const sheet = found.tags.find(tag => tag.name === 'style' && tag.attributes.some(item => item.name === block))
  const sheetEnd = sheet && found.ends.find(end => end.name === 'style' && end.start >= sheet.end)?.start
  const { list, other } = rules(sheet && sheetEnd !== undefined ? source.slice(sheet.end, sheetEnd) : '')
  let ruled = false
  const decoder = document.createElement('textarea')

  // Rules for groups first, so an element changed on its own knows what it has to outrank.
  for (const item of [...items].filter(changed).sort((a, b) => Number(b.all) - Number(a.all))) {
    const el = locate(doc, item)
    if (typeof el === 'string') { refused[item.selector] = el; continue }
    const number = Number(el.getAttribute('data-' + mark) ?? -1)
    const tag = found.tags[number]
    // An element the parser made up, or copied, has no one place in the source.
    if (!tag || tag.name !== el.localName || doc.querySelectorAll('[data-' + mark + '="' + number + '"]').length !== 1) {
      refused[item.selector] = reasons.unclear
      continue
    }
    const values = Object.entries(item.css).map(([property, { after }]) => [property, after] as [string, string]).filter(([property, value]) => allowedStyle(property, value))
    const mine: Splice[] = []
    const runs = pieces(el)
    let fault = ''
    for (const [index, { before, after }] of Object.entries(item.runs)) {
      const node = runs[Number(index)]
      const note = node?.previousSibling?.nodeType === 8 ? node.previousSibling.nodeValue!.split(':') : []
      const place = note[0] === mark ? found.words[Number(note[1])] : undefined
      const written = place && source.slice(place.start, place.end)
      decoder.innerHTML = written ?? ''
      if (!node || !place || hash(tidy(node.nodeValue!)) !== before || decoder.value !== node.nodeValue) { fault = reasons.words; break }
      const lead = /^(\s|&nbsp;|&#160;)*/.exec(written!)![0], trail = /(\s|&nbsp;|&#160;)*$/.exec(written!)![0]
      mine.push({ start: place.start, end: place.end, text: lead + escaped(after) + trail })
    }
    const group = item.all && values.length ? alike(el) : undefined
    if (item.all && values.length && !group) fault ||= reasons.unclear
    if (fault) { refused[item.selector] = fault; continue }
    if (group) {
      list.set(group, new Map([...list.get(group) ?? [], ...values.map(([property, value]) => [property, value + '!important'] as const)]))
      ruled = true
    } else if (values.length) {
      mine.push(inline(source, tag, values, property => insisted(doc, property) ||
        [...list].some(([selector, set]) => set.has(property) && matches(el, selector))))
    }
    splices.push(...mine)
    saved.push(item.selector)
  }

  if (ruled) {
    const text = '\n' + [...other, ...[...list].map(([selector, set]) => selector + '{' + [...set].map(([property, value]) => property + ':' + value).join(';') + '}')].join('\n') + '\n'
    if (sheet && sheetEnd !== undefined) splices.push({ start: sheet.end, end: sheetEnd, text })
    else {
      const at = (found.ends.find(end => end.name === 'head') ?? found.ends.findLast(end => end.name === 'body'))?.start ?? source.length
      splices.push({ start: at, end: at, text: '<style ' + block + '>' + text + '</style>\n' })
    }
  }
  let html = source
  // From the end, so earlier positions stay true.
  for (const { start, end, text } of splices.sort((a, b) => b.start - a.start || b.end - a.end)) html = html.slice(0, start) + text + html.slice(end)
  // Writing values and words adds no element apart from that one style element.
  const count = (text: string) => parse(text).querySelectorAll('*:not([' + block + '])').length
  if (count(html) !== count(source)) return { html: source, saved: [], refused: Object.fromEntries(items.filter(changed).map(item => [item.selector, reasons.unclear])) }
  return { html, saved, refused }
}

const matches = (el: Element, selector: string) => { try { return el.matches(selector) } catch { return false } }

/** The source with every start tag numbered and every run of words announced, for the parser only. */
function marked(source: string, { tags, words }: Scan, mark: string) {
  const inserts = [
    ...tags.map((tag, i) => ({ at: tag.nameEnd, text: ' data-' + mark + '="' + i + '"' })),
    ...words.map((word, i) => ({ at: word.start, text: '<!--' + mark + ':' + i + '-->' })),
  ].sort((a, b) => a.at - b.at)
  let out = '', from = 0
  for (const { at, text } of inserts) { out += source.slice(from, at) + text; from = at }
  return out + source.slice(from)
}
