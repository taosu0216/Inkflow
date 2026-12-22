import { getSchema } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { findCommands } from '../web/native/doc/commands'
import { foldedRanges } from '../web/native/doc/folding'
import { looksLikeMarkdown, markdownToHtml } from '../web/native/doc/markdown'
import { writingExtensions } from '../web/native/model'
import { stack } from '../web/shell/geometry'

describe('粘贴 Markdown', () => {
  it.each(['# 标题\n正文', '- 一\n- 二', '| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |', '```js\na\n```'])('识别 %j', text => {
    expect(looksLikeMarkdown(text)).toBe(true)
  })
  it.each(['下周三开会', '3*4*5 等于 60', '参见 [1] 和 [2]', '价格 #1'])('保留普通文字 %j', text => {
    expect(looksLikeMarkdown(text)).toBe(false)
  })
  it('网页代码和图片不会变成能运行的内容', () => {
    const html = markdownToHtml('# 标题\n\n<script>alert(1)</script>\n\n![图](https://example.org/a.png "x")')
    expect(html).not.toMatch(/<(script|img)/)
    expect(html).toContain('&lt;script>')
    expect(html).toContain('<a href="https://example.org/a.png">')
  })
})

describe('插入菜单', () => {
  it.each([['表格', 'table'], ['bg', 'table'], ['biaoge', 'table'], ['h2', 'h2'], ['liucheng', 'mermaid'], ['待办', 'task']])('%s 找到 %s', (query, id) => {
    expect(findCommands(query)[0].id).toBe(id)
  })
  it('没有匹配时不给出无关结果', () => { expect(findCommands('zzzz')).toEqual([]) })
})

it('折叠到下一个同级或更高级标题为止', () => {
  const schema = getSchema(writingExtensions())
  const heading = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] })
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    heading(1, '总'), heading(2, '甲'), { type: 'paragraph' }, heading(3, '甲一'), { type: 'paragraph' }, heading(2, '乙'), { type: 'paragraph' },
  ] })
  const at = (index: number) => { let pos = 0; for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize; return pos }
  expect(foldedRanges(doc, new Set([at(1)]))).toEqual([{ heading: at(1), from: at(2), to: at(5) }])
  // The inner fold already lies inside the outer one.
  expect(foldedRanges(doc, new Set([at(1), at(3)]))).toHaveLength(1)
  expect(foldedRanges(doc, new Set([at(0)]))[0].to).toBe(doc.content.size)
})

describe('正文旁的评论', () => {
  const card = (id: string, wanted: number, height = 100) => ({ id, wanted, height })
  const clear = (tops: Map<string, number>) => {
    const sorted = [...tops.values()].sort((a, b) => a - b)
    return sorted.every((top, i) => top >= 0 && (!i || top - sorted[i - 1] >= 110))
  }
  it('位置接近时依次排开', () => {
    const tops = stack([card('a', 200), card('b', 210), card('c', 220)])
    expect([...tops.values()]).toEqual([200, 310, 420])
  })
  it('正在看的一条对齐原文，其他的让开', () => {
    const tops = stack([card('a', 200), card('b', 210), card('c', 220)], 'c')
    expect(tops.get('c')).toBe(220)
    expect(clear(tops)).toBe(true)
  })
  it('靠近页面顶部时不会移出页面', () => {
    expect(clear(stack([card('a', 0), card('b', 4), card('c', 8)], 'c'))).toBe(true)
  })
})
