import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { compositionChanges } from '../sdk/diff'
import { projectProblem } from '../src/domain'
import { topics } from '../src/mcp/guide'
import { boardIcons, boardSize, boardWarnings, commentPlace, composeNative, describeNative, nativeData, openNative, patchNative } from '../src/native'

const page = (name: string) => readFileSync('public/guide/' + name + '.md', 'utf8')
const examples = (text: string) => [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)].map(([, block]) => JSON.parse(block))

describe('给助手的说明', () => {
  it('每个主题都有页面，每个链接都能打开', () => {
    expect(readdirSync('public/guide').map(name => name.replace('.md', '')).sort()).toEqual(Object.keys(topics).sort())
    for (const file of ['public/llms.txt', 'skills/inkflow/SKILL.md', ...Object.keys(topics).map(name => 'public/guide/' + name + '.md')]) {
      for (const [, path] of readFileSync(file, 'utf8').matchAll(/(\/guide\/[a-z]+\.md)/g)) expect(existsSync('public' + path), file + ' ' + path).toBe(true)
    }
  })

  it('文档和白板示例照抄就能保存和修改', () => {
    const [document, blocks] = examples(page('document'))
    const saved = composeNative(document)
    expect(saved.title).toBe(document.title)
    expect(patchNative(saved, blocks).delta).toBeDefined()
    const [board, edits] = examples(page('board'))
    board.shapes.push({ id: 'old', type: 'note', x: 0, y: 0 })
    expect(patchNative(composeNative(board), edits).delta).toBeDefined()
  })

  it('白板说明里的图标和尺寸与程序一致', () => {
    const text = page('board')
    expect(text.split('## 图标名称')[1].replaceAll(/```\w*/g, '').trim().split(/\s+/)).toEqual(boardIcons)
    for (const type of ['rect', 'star', 'note', 'text', 'frame', 'icon'] as const) expect(text).toContain(boardSize(type).join(' × '))
  })
})

describe('白板排版提示', () => {
  const at = (id: string, x: number, more: object = {}) => ({ id, type: 'rect', x, y: 0, text: '短', ...more })
  const warn = (...shapes: object[]) => boardWarnings({ title: '板', kind: 'board', shapes })
  it('整齐的白板和说明里的示例没有提示', () => {
    expect(boardWarnings(examples(page('board'))[0])).toEqual([])
    expect(warn({ id: 'z', type: 'frame', x: -50, y: -50, w: 900, h: 300 }, at('a', 0), at('b', 300), { id: 'i', type: 'icon', icon: 'star', x: 10, y: 10 }, { id: 'c', type: 'arrow', from: 'a', to: 'b' })).toEqual([])
    expect(boardWarnings({ title: '稿', kind: 'document', blocks: [] })).toEqual([])
  })
  it('指出放不下的文字、重叠的图形和穿过图形的连线', () => {
    expect(warn(at('a', 0, { text: '字'.repeat(24) }), at('b', 300, { text: '字'.repeat(40) }))).toEqual([expect.stringMatching(/^"b" 的文字/)])
    expect(warn(at('a', 0), at('b', 100))).toEqual(['"a" 和 "b" 重叠。'])
    const inside = at('s', 10, { y: 10, w: 40, h: 40, text: '' })
    expect(warn(at('a', 0), inside)).toEqual(['"a" 和 "s" 重叠。'])
    expect(warn(at('a', 0, { text: '' }), inside)).toEqual([])
    const line = { id: 'l', type: 'arrow', from: 'a', to: 'c' }
    expect(warn(at('a', 0), at('b', 300), at('c', 600), line)).toEqual([expect.stringMatching(/"l" 穿过 "b"/)])
    expect(warn(at('a', 0), at('b', 300), at('c', 600), { ...line, bend: 120 })).toEqual([])
  })
})

describe('错误说明', () => {
  const problem = (input: unknown) => { try { composeNative(input) } catch (error) { return (error as Error).message } }
  it('指出出错的位置和可用的写法', () => {
    const document = (...blocks: unknown[]) => problem({ title: '稿', kind: 'document', blocks })
    expect(document({ type: 'divider' }, { type: 'todo', text: '' })).toMatch(/^blocks\[1\]：type 可用 .*task.*收到 "todo"/)
    expect(document({ type: 'quote', blocks: [{ type: 'heading', text: '', level: 9 }] })).toMatch(/^blocks\[0\]\.blocks\[0\]：.*1 至 6/)
    expect(document({ type: 'paragraph', txt: '' })).toMatch(/txt.*可用字段有.*text/)
    const board = (...shapes: unknown[]) => problem({ title: '板', kind: 'board', shapes })
    expect(board({ type: 'icon', icon: 'arrow', x: 0, y: 0 }, { type: 'rect', x: 0, y: 0 })).toMatch(/^shapes\[0\]：.*arrow-right/)
    expect(board({ id: 'a', type: 'rect', x: 0, y: 0 }, { type: 'arrow', from: 'a', to: 'b' })).toMatch(/^shapes\[1\]：.*"b" 不存在/)
  })
  it('网页作品说明缺少的入口、超出的大小和不能公开的文件', () => {
    const html = (files: Record<string, string>) => projectProblem({ title: '页', kind: 'html', files })
    expect(html({ 'index.html': '' })).toBeUndefined()
    expect(html({ 'main.html': '' })).toContain('index.html')
    expect(html({ 'index.html': 'x'.repeat(97 * 1024) })).toMatch(/98 KiB.*96 KiB/)
    expect(html({ 'index.html': '', '.env': '' })).toContain('.env')
  })
})

describe('再次提交本地文件', () => {
  it('只改动不同的段落，保留其他段落的内部编号和选项', () => {
    const local = { title: '稿', kind: 'document', blocks: [
      { type: 'heading', level: 1, text: '标题' }, { type: 'paragraph', text: [{ choice: { options: ['甲', '乙'] } }] },
      { type: 'bullet', text: '一' }, { type: 'bullet', text: '二' }, { type: 'paragraph', text: '尾' }] }
    const saved = composeNative(local)
    expect(compositionChanges(describeNative(saved), local)).toEqual([])
    const next = structuredClone(local)
    next.blocks[0].text = '新标题'
    next.blocks.splice(3, 1, { type: 'bullet', text: '三' }, { type: 'bullet', text: '四' })
    next.blocks.pop()
    const changes = compositionChanges(describeNative(saved), next)!
    expect(changes).toHaveLength(2)
    const result = patchNative(saved, changes).draft
    expect(compositionChanges(describeNative(result), next)).toEqual([])
    expect(nativeData(result).epoch).toBe(nativeData(saved).epoch)
    const choice = (value: unknown) => /"choice":\{"id":"([^"]+)"/.exec(JSON.stringify(value))![1]
    expect(choice(describeNative(result))).toBe(choice(describeNative(saved)))
    expect(compositionChanges(describeNative(saved), { ...local, theme: 'pine' })).toBeUndefined()
  })
  it('白板按编号增加、修改和删除，去掉的样式也会恢复默认', () => {
    const local = { title: '板', kind: 'board', shapes: [{ id: 'a', type: 'rect', x: 0, y: 0, fill: 'semi' }, { id: 'b', type: 'note', x: 300, y: 0 }, { id: 'c', type: 'arrow', from: 'a', to: 'b' }] }
    const next = { ...local, shapes: [{ id: 'a', type: 'rect', x: 5, y: 0 }, { id: 'd', type: 'star', x: 300, y: 0 }, { id: 'c', type: 'arrow', from: 'a', to: 'd' }] }
    const saved = composeNative(local), result = patchNative(saved, compositionChanges(describeNative(saved), next)).draft
    expect(compositionChanges(describeNative(result), next)).toEqual([])
    expect(describeNative(result)).toMatchObject({ shapes: expect.arrayContaining([expect.not.objectContaining({ fill: 'semi' })]) })
  })
})

describe('评论位置', () => {
  const encode = (value: object) => 'ink:1:' + JSON.stringify(value)
  it('文档评论给出段落编号，前面插入内容后编号随之变化，删除后说明已不在', () => {
    const draft = composeNative({ title: '稿', kind: 'document', blocks: [{ type: 'bullet', text: '一' }, { type: 'bullet', text: '二' }, { type: 'paragraph', text: '集合时间' }] })
    const { epoch } = nativeData(draft), fragment = openNative(draft).getXmlFragment('default')
    const at = (type: Y.XmlText, index: number) => encode({ kind: 'text', epoch, offset: 0, quote: '原文',
      position: btoa(String.fromCharCode(...Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(type, index, -1)))) })
    const second = ((fragment.get(0) as Y.XmlElement).get(1) as Y.XmlElement).firstChild as Y.XmlElement
    const item = at(second.firstChild as Y.XmlText, 1), paragraph = at((fragment.get(1) as Y.XmlElement).firstChild as Y.XmlText, 2)
    expect(commentPlace(draft, item)).toEqual({ block: 1, quote: '原文', text: '二' })
    expect(commentPlace(draft, paragraph)).toEqual({ block: 2, quote: '原文', text: '集合时间' })
    const moved = patchNative(draft, [{ op: 'splice', index: 0, deleteCount: 0, blocks: [{ type: 'divider' }] }]).draft
    expect(commentPlace(moved, paragraph)).toMatchObject({ block: 3 })
    const gone = patchNative(draft, [{ op: 'splice', index: 2, deleteCount: 1, blocks: [] }]).draft
    expect(commentPlace(gone, paragraph)).toMatchObject({ removed: true })
    expect(commentPlace(composeNative(describeNative(draft)), paragraph)).toEqual({ quote: '原文', removed: true })
  })
  it('白板评论给出图形，网页评论给出屏幕位置', () => {
    const draft = composeNative({ title: '板', kind: 'board', shapes: [{ id: 'a', type: 'note', x: 0, y: 0, text: '出发' }] }), { epoch } = nativeData(draft)
    expect(commentPlace(draft, encode({ kind: 'board', epoch, id: 'a', x: .5, y: .5 }))).toEqual({ shape: 'a', type: 'note', text: '出发' })
    expect(commentPlace(draft, encode({ kind: 'board', epoch, id: 'z', x: .5, y: .5 }))).toMatchObject({ removed: true })
    expect(commentPlace(draft, 'view:12.40,80.00')).toEqual({ screen: '可见区域从左 12%、从上 80%' })
    expect(commentPlace(draft)).toBeUndefined()
  })
})
