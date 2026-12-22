import { describe, expect, it } from 'vitest'
import { readReviewBlock } from '../src/review.ts'
import { finish, fromData, jsonProblem, parseTable, pasteRecords, problems, toData, type FormType, recordsTable, withoutSpares } from '../web/native/doc/forms/model.ts'

const blocks: [FormType, Record<string, unknown>][] = [
  ['gallery', { id: 'g', question: '选哪个？', height: 200, recommend: 'b', options: [{ id: 'a', label: '甲', html: '<b>1</b>' }, { id: 'b', label: '乙', note: '快', image: 'asset:' + 'a'.repeat(64) + '.png' }] }],
  ['check', { id: 'c', claim: '一致', by: 'agent', design: 'g', after: { label: '现在', text: '一样' }, evidence: 'ok' }],
  ['chart', { id: 'v', form: 'bar', x: ['一', '二'], series: [{ name: '次', values: [1, null] }], source: 'logs' }],
  ['records', { id: 't', source: 'db', columns: [{ id: 'n', label: '名', type: 'text' }, { id: 's', label: '定', type: 'select', options: ['做', '不做'], editable: true }, { id: 'd', label: '天', type: 'number', total: 'sum' }, { id: 'ok', label: '好', type: 'check' }], rows: [{ id: 'r1', n: '甲', s: '做', d: 0, ok: false }, { id: 'r2' }] }],
  ['image', { src: 'asset:' + 'b'.repeat(64) + '.webp', alt: '图', width: 320 }],
  ['notes', { text: '  两边的空格保留  ' }],
  ['file', { src: 'asset:' + 'c'.repeat(64) + '.bin', name: 'a.zip', size: 3 }],
]

describe('forms', () => {
  it.each(blocks)('%s goes through the form unchanged', (type, data) => {
    const written = toData(type, fromData(type, data))
    expect(readReviewBlock({ type, ...written })).toEqual(readReviewBlock({ type, ...data }))
    expect(problems(type, fromData(type, data))).toEqual({})
  })
  it('keeps what the form cannot show, so the shared check still reports it', () => {
    const result = finish('notes', toData('notes', fromData('notes', { text: 'a', colour: 1 })))
    expect(result).toEqual({ problem: '「高级」里有不认识的字段 colour，请删掉。' })
  })
  it('points at the place in broken JSON', () => {
    expect(jsonProblem('{"a":1}')).toBe('')
    expect(jsonProblem('{\n  "a": 1,\n}')).toBe('第 3 行第 1 个字附近：最后一项后面多了一个逗号。')
    expect(jsonProblem('{"a" 1}')).toContain('冒号')
    expect(jsonProblem('{"a":"没有结尾}')).toContain('引号')
  })
  it('reads copied cells, including a quoted line break', () => {
    expect(parseTable('a\tb\r\n"第一行\n第二行"\t"说 ""好"""\r\n')).toEqual([['a', 'b'], ['第一行\n第二行', '说 "好"']])
  })
  it('keeps row ids when a table without them is imported again', () => {
    const draft = fromData('records', { id: 't', columns: [{ id: 'city', label: '城市' }, { id: 'n', label: '人数', type: 'number' }], rows: [{ id: 'hz', city: '杭州', n: 12 }, { id: 'sh', city: '上海', n: 30 }] })
    const rows = recordsTable(draft, '城市,人数\n上海,31\n北京,8\n杭州,12').rows
    expect([rows[0].id, rows[2].id]).toEqual(['sh', 'hz'])
    expect(['sh', 'hz']).not.toContain(rows[1].id)
  })
  it('takes words above numbers as a new header, and other words as data', () => {
    // 定 is filled in by people, so a new table does not take it away.
    const draft = fromData('records', blocks[3][1])
    expect(pasteRecords(draft, 0, 0, [['城市', '人数'], ['杭州', '12']]).columns.map(column => column.label)).toEqual(['城市', '人数', '定'])
    expect(pasteRecords(draft, 0, 0, [['丙', '做'], ['丁', '不做']]).rows.map(row => row.id)).toEqual(['r1', 'r2'])
  })
  it('drops unused lines of a new table, but keeps blank lines that others are meant to fill', () => {
    const columns = [{ id: 'a', label: 'A', type: 'text' }], rows = [{ id: '1', a: 'x' }, { id: '2' }]
    expect(withoutSpares({ columns, rows }).rows).toEqual([rows[0]])
    expect(withoutSpares({ columns: [{ ...columns[0], editable: true }], rows }).rows).toEqual(rows)
  })
  it('never gives two lines the same key, even when a file repeats an id', () => {
    const draft = fromData('records', blocks[3][1])
    const { rows } = recordsTable(draft, 'id,名\nr1,甲\nr1,乙')
    expect(new Set(rows.map(row => row.key)).size).toBe(2)
  })
})
