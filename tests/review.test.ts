import { expect, it } from 'vitest'
import { composeNative, describeNative, nativeAssets, patchNative } from '../src/native'
import { cellProblem, fingerprint, type Check, type Column } from '../src/review'
import { feedbackProblem, stands } from '../src/feedback'
import { pictureType } from '../src/picture'

const hash = 'a'.repeat(64)
const blocks = [
  { type: 'gallery', id: 'layout', question: '设置页用哪种布局？', recommend: 'side', options: [
    { id: 'side', label: '左侧导航', html: '<b>侧</b>', note: '设置多时好找' }, { id: 'tabs', label: '顶部标签', image: 'asset:' + hash + '.png' }] },
  { type: 'check', id: 'match', claim: '设置页和选定的方案一致', by: 'person', design: 'layout', after: { image: 'asset:' + hash + '.png' } },
  { type: 'records', id: 'triage', columns: [{ id: 'title', label: '问题', type: 'text' },
    { id: 'level', label: '级别', type: 'select', options: ['高', '低'], editable: true }, { id: 'cost', label: '人天', type: 'number', total: 'sum' }],
    rows: [{ id: 'a', title: '登录失败', level: '高', cost: 2 }, { id: 'b', title: '文案' }] },
  { type: 'chart', id: 'weekly', form: 'line', x: ['周一', '周二'], series: [{ name: '访问', values: [3, null] }], unit: '次' },
  { type: 'image', src: 'asset:' + hash + '.png', alt: '首页截图', width: 640 },
  { type: 'notes', text: '这里停一下，等大家看图。' },
]
const work = (list: unknown[] = blocks) => composeNative({ kind: 'document', title: '评审', blocks: list })

it('returns every review block exactly as the author wrote it', () => {
  const { blocks: saved } = describeNative(work()) as { blocks: unknown[] }
  expect(saved).toEqual(blocks)
  expect([...nativeAssets(work())]).toEqual([hash + '.png'])
})

it('changes one block without touching its neighbours', () => {
  const { draft } = patchNative(work(), [{ op: 'splice', index: 3, deleteCount: 1, blocks: [{ ...blocks[3], x: ['周一', '周三'] }] }])
  const { blocks: saved } = describeNative(draft) as { blocks: any[] }
  expect(saved[3].x).toEqual(['周一', '周三'])
  expect(saved.filter((_, index) => index !== 3)).toEqual(blocks.filter((_, index) => index !== 3))
})

it.each([
  ['a repeated id', [blocks[0], { ...blocks[1], id: 'layout' }], /重复/],
  ['a remote picture', [{ type: 'image', src: 'https://example.org/a.png', alt: 'x' }], /asset/],
  ['an SVG picture', [{ type: 'image', src: 'data:image/svg+xml;base64,PHN2Zz4=', alt: 'x' }], /asset/],
  ['an agent claim without evidence', [{ type: 'check', id: 'a', claim: '接口可用', by: 'agent' }], /evidence/],
  ['a gap without a reason', [{ type: 'check', id: 'a', claim: '真机', by: 'gap' }], /reason/],
  ['a cell outside its options', [{ ...blocks[2], rows: [{ id: 'a', level: '中' }] }], /blocks\[0\].*level.*高、低/],
  ['a series of the wrong length', [{ ...blocks[3], x: ['周一'] }], /values/],
  ['an unknown recommendation', [{ ...blocks[0], recommend: 'x' }], /recommend/],
])('explains %s', (_, list, message) => { expect(() => work(list as unknown[])).toThrow(message as RegExp) })

it('asks for a new verdict when the evidence changes, and only then', () => {
  const claim = blocks[1] as Check
  expect(fingerprint({ ...claim })).toBe(fingerprint(claim))
  expect(fingerprint({ ...claim, after: { image: 'asset:' + 'b'.repeat(64) + '.png' } })).not.toBe(fingerprint(claim))
})

it('checks cells and decisions', () => {
  const date: Column = { id: 'd', label: '日期', type: 'date' }
  expect(cellProblem(date, '2026-02-30')).toBeTruthy()
  expect(cellProblem(date, '2026-02-28')).toBeUndefined()
  expect(feedbackProblem('layout', 'pick', 'side', undefined)).toBeUndefined()
  expect(feedbackProblem('triage/a/level', 'cell', '低', undefined)).toBeUndefined()
  for (const [target, kind, value] of [['__proto__', 'pick', 'side'], ['layout', 'pick', { a: 1 }], ['a/b', 'cell', 1], ['match', 'verdict', { result: 'maybe', seen: 'x' }], ['page/size', 'values', 'x'.repeat(3000)]] as const)
    expect(feedbackProblem(target, kind, value, undefined)).toBeTruthy()
})

it('lets the text replace an answer once it changes', () => {
  const editor = { value: '下午', text: '下午' }, reviewer = { value: '下午', text: '早上' }, first = { value: '下午' }
  // Written by an editor, then undone to nothing or to the earlier answer.
  expect([stands(editor, '下午'), stands(editor, null), stands(editor, '早上')]).toEqual([true, false, false])
  // Picked beside the text by someone who may only comment.
  expect([stands(reviewer, '早上'), stands(reviewer, null), stands(reviewer, '晚上')]).toEqual([true, true, false])
  expect([stands(first, null), stands(first, '早上')]).toEqual([true, false])
})

it('recognises pictures by their bytes', () => {
  expect(pictureType(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('png')
  expect(pictureType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeUndefined()
})
