import { expect, test } from 'vitest'
import { askedIn, namesIn } from '../src/changes'
import { composeNative, describeNative } from '../src/native'

const project = composeNative({ kind: 'document', title: '周会', blocks: [
  { type: 'paragraph', text: [{ text: '请 ' }, { mention: { name: 'AI 助手', id: 'agent' } }, { text: ' 补上预算' }] },
  { type: 'paragraph', text: [{ mention: { name: '小林', id: 'p1' } }, { text: ' 在 ' }, { date: '2026-12-25' }, { text: ' 前确认' }] },
  { type: 'task', text: [{ mention: { name: '阿远' } }, { text: ' 发通知' }] },
] })

test('正文里 @AI 助手 的行会交给助手，@ 同事的行不会', () => {
  expect(askedIn(describeNative(project))).toEqual(['请 @AI 助手 补上预算'])
  expect(namesIn(describeNative(project)).map(item => [item.name, item.id])).toEqual([['AI 助手', 'agent'], ['小林', 'p1'], ['阿远', undefined]])
})
