import { Rows } from '../../../shell/Wait'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { common, createLowlight } from 'lowlight'
import { parseCsv } from '../../../../src/csv'
import { markdownToHtml } from '../markdown'
import type { Address } from './address'
import { extension, languageOf, sizeOf, type Kind } from './kinds'
import { Missing } from './Media'

const lowlight = createLowlight(common)
type TextKind = Extract<Kind, 'markdown' | 'table' | 'json' | 'code'>
// A table needs more of the file to count its rows. Colouring text is the slow part, so it stops early.
const limits: Record<TextKind, number> = { markdown: 256 * 1024, table: 2 * 1024 * 1024, json: 256 * 1024, code: 256 * 1024 }
const shownRows = 500, shownColumns = 50, shownLines = 3000

function useText(address: Address, limit: number) {
  const [state, set] = useState<{ text?: string; failed?: boolean }>({})
  useEffect(() => {
    let current = true
    address().then(url => fetch(url, { headers: { Range: 'bytes=0-' + (limit - 1) } })).then(async response => {
      if (!response.ok) throw Error()
      // Streaming mode drops a character cut in half at the end instead of showing a broken one.
      const text = new TextDecoder().decode(await response.arrayBuffer(), { stream: true })
      if (current) set({ text })
    }).catch(() => { if (current) set({ failed: true }) })
    return () => { current = false }
  }, [address, limit])
  return state
}

const attributes: Record<string, string[]> = { a: ['href'], ol: ['start'], td: ['align'], th: ['align'], code: ['class'], ul: ['data-type'], li: ['data-type', 'data-checked'] }
/** Raw markup is already shown as words. This removes what a link or an attribute could still do. */
function safeHtml(source: string) {
  const body = new DOMParser().parseFromString(markdownToHtml(source), 'text/html').body
  body.querySelectorAll('script,style,iframe,object,embed,form,img,svg,math,meta,link,base').forEach(node => node.remove())
  body.querySelectorAll('*').forEach(node => {
    for (const { name } of [...node.attributes]) if (!attributes[node.localName]?.includes(name)) node.removeAttribute(name)
    if (node.localName !== 'a') return
    if (!/^(?:https?:|mailto:)/i.test(node.getAttribute('href') ?? '')) node.removeAttribute('href')
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer nofollow')
  })
  return body.innerHTML
}

type Tree = ReturnType<typeof lowlight.highlight>['children'][number]
const paint = (node: Tree, key: number): ReactNode => node.type === 'text' ? node.value
  : node.type === 'element' ? <span key={key} className={(node.properties.className as string[] | undefined)?.join(' ')}>{node.children.map((child, index) => paint(child as Tree, index))}</span> : null

function Code({ text, language }: { text: string; language?: string }) {
  const lines = useMemo(() => text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n'), [text])
  const source = lines.slice(0, shownLines).join('\n')
  const coloured = useMemo(() => language && lowlight.registered(language) ? lowlight.highlight(language, source).children.map(paint) : source, [source, language])
  return <>
    <div className="ink-attach-code" tabIndex={0} role="region" aria-label="文件内容">
      <pre aria-hidden="true">{Array.from({ length: Math.min(lines.length, shownLines) }, (_, index) => index + 1).join('\n')}</pre>
      <pre><code>{coloured}</code></pre>
    </div>
    {lines.length > shownLines && <p className="ink-attach-note">只显示开头 {shownLines} 行，共读到 {lines.length} 行。完整内容请下载。</p>}
  </>
}

function Sheet({ text, separator, partial }: { text: string; separator: string; partial: boolean }) {
  const rows = useMemo(() => {
    const rows = parseCsv(text, separator)
    // The last row of a cut file is usually half a row.
    return partial ? rows.slice(0, -1) : rows
  }, [text, separator, partial])
  const [head, ...body] = rows
  if (!head) return <Missing>这个表格是空的。</Missing>
  const columns = Math.min(shownColumns, rows.slice(0, shownRows).reduce((most, row) => Math.max(most, row.length), 0))
  const cells = Array.from({ length: columns }, (_, index) => index)
  return <>
    <div className="ink-attach-table" tabIndex={0} role="region" aria-label="表格内容"><table>
      <thead><tr>{cells.map(column => <th key={column}>{head[column]}</th>)}</tr></thead>
      <tbody>{body.slice(0, shownRows).map((row, index) => <tr key={index}>{cells.map(column => <td key={column}>{row[column]}</td>)}</tr>)}</tbody>
    </table></div>
    <p className="ink-attach-note">{partial ? '文件较大，读到的部分有 ' + body.length + ' 行' : '共 ' + body.length + ' 行'}
      {body.length > shownRows && '，显示前 ' + shownRows + ' 行'}{head.length > columns && '，只显示前 ' + columns + ' 列'}。</p>
  </>
}

export function TextContent({ kind, name, size, address }: { kind: TextKind; name: string; size: number; address: Address }) {
  const limit = limits[kind], partial = size > limit
  const { text, failed } = useText(address, limit)
  const shown = useMemo(() => {
    if (text === undefined || kind !== 'json' || partial) return text
    try { return JSON.stringify(JSON.parse(text), null, 2) } catch { return text }
  }, [text, kind, partial])
  const html = useMemo(() => kind === 'markdown' && shown !== undefined ? safeHtml(shown) : '', [kind, shown])
  if (failed) return <Missing>文件读取失败，请稍后重试或下载。</Missing>
  if (shown === undefined) return <Rows label="正在读取" shape="lines" count={6} style={{ padding: '10px 16px', boxSizing: 'border-box' }} />
  return <>
    {kind === 'markdown' ? <div className="ink-attach-markdown" tabIndex={0} role="region" aria-label="文件内容" dangerouslySetInnerHTML={{ __html: html }} />
      : kind === 'table' ? <Sheet text={shown} separator={extension(name) === 'tsv' ? '\t' : ','} partial={partial} />
      : <Code text={shown} language={kind === 'json' ? 'json' : languageOf(name)} />}
    {partial && <p className="ink-attach-note">只读取了开头 {sizeOf(limit)}。完整内容请下载。</p>}
  </>
}
