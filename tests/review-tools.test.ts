import { expect, it } from 'vitest'
import { describeChanges } from '../src/changes'
import { parseCsv, recordsFromCsv } from '../src/csv'
import { describeDecisions, pendingRounds } from '../src/decisions'
import { fingerprint, type Check, type Column } from '../src/review'
import type { FeedbackEntry, FeedbackRound } from '../src/feedback'

it('reads quoted CSV and types new columns from their values', () => {
  expect(parseCsv('\ufeffa,b\r\n"1,5","他说""好"""\r\n"两\n行",\r\n')).toEqual([['a', 'b'], ['1,5', '他说"好"'], ['两\n行', '']])
  const { columns, rows } = recordsFromCsv('id,name,金额,日期,编码\nx,甲,"1,200.5",2026-01-31,007\ny,乙,,,008\n')
  expect(columns.map(column => [column.label, column.type])).toEqual([['name', 'text'], ['金额', 'number'], ['日期', 'date'], ['编码', 'text']])
  expect(rows[0]).toMatchObject({ id: 'x', name: '甲', [columns[1].id]: 1200.5, [columns[3].id]: '007' })
  expect(Object.keys(rows[1])).toEqual(['id', 'name', columns[3].id])
})

it('keeps known columns and names the row and column of a wrong cell', () => {
  const known: Column[] = [{ id: 'level', label: '级别', type: 'select', options: ['高', '低'], editable: true }]
  expect(recordsFromCsv('级别\n高\n', known).columns).toEqual(known)
  expect(() => recordsFromCsv('级别\n中\n', known)).toThrow(/第 2 行「级别」.*高、低/)
  expect(() => recordsFromCsv('a,a\n1,2')).toThrow(/重复/)
})

it('lists what changed in a document and on a board', () => {
  const text = (text: string) => ({ type: 'paragraph', text })
  expect(describeChanges({ title: '旧', blocks: [text('一'), text('二'), text('三')] }, { title: '新', blocks: [text('一'), text('改'), text('三'), text('四')] }))
    .toEqual([{ changed: 'title', before: '旧', after: '新' }, { block: 1, before: ['二'], after: ['改'] }, { block: 3, after: ['四'] }])
  expect(describeChanges({ shapes: [{ id: 'a', type: 'note', x: 0, text: '甲' }, { id: 'b', type: 'note', text: '乙' }] }, { shapes: [{ id: 'a', type: 'note', x: 9, text: '甲' }] }))
    .toEqual([{ shape: 'b', removed: '乙' }, { shape: 'a', before: { x: 0 }, after: { x: 9 } }])
})

it('explains decisions in words and marks a verdict on older evidence', () => {
  const claim: Check = { type: 'check', id: 'match', claim: '颜色一致', by: 'person', after: { text: '蓝' } }
  const blocks = [{ type: 'paragraph', text: [{ choice: { id: 'freq', options: ['每天', '每周'] } }] },
    { type: 'callout', blocks: [{ type: 'gallery', id: 'layout', question: '哪种布局？', options: [{ id: 'a', label: '侧栏', text: 'x' }, { id: 'b', label: '标签', text: 'y' }] }] }, claim]
  const entry = (target: string, kind: FeedbackEntry['kind'], value: unknown) => ({ target, kind, value, author: '小林', at: '', revision: 1 })
  expect(describeDecisions(blocks, [entry('layout', 'pick', 'b'), entry('freq', 'answer', '每周'), entry('match', 'verdict', { result: 'reject', seen: 'old' }),
    entry('match', 'verdict', { result: 'pass', seen: fingerprint(claim) }), entry('gone', 'pick', 'a')])).toEqual([
    { target: 'layout', question: '哪种布局？', picked: 'b', label: '标签', by: '小林' }, { target: 'freq', question: '每天 / 每周', answer: '每周', by: '小林' },
    { target: 'match', claim: '颜色一致', verdict: '驳回', outdated: true, by: '小林' }, { target: 'match', claim: '颜色一致', verdict: '通过', by: '小林' },
    { target: 'gone', question: undefined, picked: 'a', removed: true, by: '小林' }])
  const round = (number: number, more: object): FeedbackRound => ({ number, author: '', at: '', revision: 1, entries: [], ...more })
  expect(pendingRounds([round(1, { receivedAt: 'x' }), round(2, { withdrawnAt: 'x' }), round(3, {})]).map(item => item.number)).toEqual([3])
})
