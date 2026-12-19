import { describe, expect, it } from 'vitest'
import { compileProject } from '../web/compiler'

describe('isolated preview', () => {
  it('applies the resource restrictions before any authored script runs', () => {
    const html = '<!doctype html><html><body><script>document.body.textContent="OK"</script></body></html>'
    const { html: output } = compileProject({ title: 'test', kind: 'html', files: { 'index.html': html } })
    expect(output).toContain('document.body.textContent="OK"')
    expect(output.indexOf("default-src 'none'")).toBeLessThan(output.indexOf('document.body.textContent'))
    expect(output).toContain("connect-src 'none'")
    expect(output).toContain("form-action 'none'")
  })

  it('renders Markdown as text and markup without enabling scripts or external links', () => {
    const { html: output } = compileProject({
      kind: 'markdown', title: 'readme', files: {
        'index.md': '# 试用\n\n**欢迎**\n\n<script>example()</script>\n\n[open](https://example.org)',
      },
    })
    expect(output).toContain('<h1>试用</h1>')
    expect(output).toContain('<strong>欢迎</strong>')
    expect(output).not.toContain('<script>')
    expect(output).not.toContain('href="https://example.org')
  })

  it('supports nested TSX, ignores type imports and protects script/style boundaries', () => {
    const { html: output } = compileProject({
      title: 'demo', kind: 'react', files: {
        'main.tsx': 'import Card from "./ui/Card"; export default () => <Card />',
        'ui/Card.tsx': 'import type { ReactNode } from "react"; export default (): ReactNode => <p>{"</script><b>"}</p>',
        'styles.css': 'p::before { content: "</style><h1>" }',
      },
    })
    expect(output).toContain('ui/Card.tsx')
    expect(output).not.toContain('</script><b>')
    expect(output).not.toContain('</style><h1>')
    expect(output).not.toContain('ReactNode')
    expect(output).not.toContain('<Card />')
  })

  it('identifies missing entry files and broken source files', () => {
    expect(() => compileProject({ title: 'demo', kind: 'html', files: {} })).toThrow('index.html')
    expect(() => compileProject({ title: 'demo', kind: 'react', files: { 'main.tsx': 'export default () => <' } })).toThrow('main.tsx')
  })
})

describe('Inkflow embeds', () => {
  const document = (body: string) => compileProject({
    title: 'Review', kind: 'markdown', files: {
      'index.md': body, 'ui/one.html': '<button>One</button><script>start()</script>', 'two.html': '<div>Two</div>',
      'hidden.txt': 'plain text',
    },
  })
  const block = (text: string) => ['```inkflow', text, '```'].join('\n')

  it('keeps unknown files, unsupported paths, regular code and raw HTML inert', () => {
    for (const body of [block('../two.html'), block('missing.html'), block('hidden.txt'), block('ui/one.html\ntwo.html'),
      block('two.html').replace('inkflow', 'html'), '<script>start()</script>']) {
      const { html, scripts } = document(body)
      expect(scripts).toBe(false)
      expect(html).not.toContain('<script')
      expect(html).toContain("script-src 'none'")
    }
  })

  it('mounts several interactive snippets in document order without enabling raw Markdown HTML', () => {
    const { html, scripts } = document([block('ui/one.html'), '**Between**', block('./two.html'), '<script>raw()</script>'].join('\n\n'))
    expect(scripts).toBe(true)
    expect(html).toContain('<button>One</button><script>start()</script>')
    expect(html).toContain('<div>Two</div>')
    expect(html.indexOf('<button>One')).toBeLessThan(html.indexOf('<strong>Between'))
    expect(html.indexOf('<strong>Between')).toBeLessThan(html.indexOf('<div>Two'))
    expect(html).not.toContain('<script>raw()')
    expect(html).toContain("connect-src 'none'")
  })
})
