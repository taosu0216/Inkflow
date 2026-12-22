// Where each start tag and each run of words sits in an HTML source. Only positions come from here: the tree is
// built by the browser's own parser, so it matches what the page really had.
export type Attribute = { name: string; end: number; value?: { start: number; end: number; quote: string } }
export type Tag = { start: number; end: number; name: string; nameEnd: number; close: number; attributes: Attribute[] }
export type Scan = { tags: Tag[]; words: { start: number; end: number }[]; ends: { name: string; start: number }[] }

/** Elements whose content is text to the parser, however much it looks like markup. */
const raw = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext'])
const space = /[\t\n\f\r ]/

export function scan(source: string): Scan {
  const found: Scan = { tags: [], words: [], ends: [] }
  const after = (mark: string, from: number) => { const at = source.indexOf(mark, from); return at < 0 ? source.length : at + mark.length }
  let at = 0, text = 0
  const flush = (to: number) => { if (source.slice(text, to).trim()) found.words.push({ start: text, end: to }) }
  while ((at = source.indexOf('<', at)) >= 0) {
    const next = source[at + 1] ?? ''
    let end: number
    if (source.startsWith('<!--', at)) end = after('-->', at + 2)
    else if (source.startsWith('<![CDATA[', at)) end = after(']]>', at + 9)
    else if (next === '!' || next === '?') end = after('>', at + 2)
    else if (next === '/') {
      const name = /^[a-z][^\t\n\f\r />]*/i.exec(source.slice(at + 2, at + 80))?.[0]
      if (name) found.ends.push({ name: name.toLowerCase(), start: at })
      end = after('>', at + 2)
    } else if (/[a-z]/i.test(next)) {
      const tag = startTag(source, at)
      if (!tag) break
      flush(at)
      found.tags.push(tag)
      end = tag.end
      if (raw.has(tag.name)) {
        const close = new RegExp('</' + tag.name + '(?=[\\t\\n\\f\\r />])', 'gi')
        close.lastIndex = end
        end = close.exec(source)?.index ?? source.length
      }
      at = text = end
      continue
    } else { at++; continue }
    flush(at)
    at = text = end
  }
  flush(source.length)
  return found
}

function startTag(source: string, start: number): Tag | undefined {
  let at = start + 1
  const skip = (test: (char: string) => boolean) => { while (at < source.length && test(source[at]!)) at++ }
  skip(char => !space.test(char) && char !== '/' && char !== '>')
  const tag: Tag = { start, end: 0, name: source.slice(start + 1, at).toLowerCase(), nameEnd: at, close: 0, attributes: [] }
  for (;;) {
    skip(char => space.test(char))
    if (at >= source.length) return
    if (source[at] === '>' || source.startsWith('/>', at)) {
      tag.close = at
      tag.end = at + (source[at] === '>' ? 1 : 2)
      return tag
    }
    if (source[at] === '/') { at++; continue }
    const from = at++
    skip(char => !space.test(char) && char !== '/' && char !== '>' && char !== '=')
    const attribute: Attribute = { name: source.slice(from, at).toLowerCase(), end: at }
    tag.attributes.push(attribute)
    skip(char => space.test(char))
    if (source[at] !== '=') continue
    at++
    skip(char => space.test(char))
    const quote = source[at] === '"' || source[at] === "'" ? source[at]! : ''
    if (quote) at++
    const value = at
    skip(char => quote ? char !== quote : !space.test(char) && char !== '>')
    attribute.value = { start: value, end: at, quote }
    if (quote) at++
    attribute.end = at
  }
}
