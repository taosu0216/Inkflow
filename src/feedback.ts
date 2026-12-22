import { editProblem } from './edit.ts'
import { isReference } from './review.ts'
import type { Vote } from './votes.ts'

/** What people decided about one place in a work. The latest value for a target wins. */
export type FeedbackKind = 'pick' | 'answer' | 'verdict' | 'cell' | 'values' | 'edit'
export type FeedbackEntry = {
  target: string; kind: FeedbackKind; value: unknown; note?: string
  author: string; at: string; revision: number
  /** Answers only: what the text said right after the pick. */
  text?: string | null
  /** The round that carried this value to an agent. Changing the value removes it. */
  round?: number
  /** Cells only: the author's value when the person decided. */
  was?: string | number | boolean | null
  /** Who decided, from the connection and never from a name. Only the room sees it. */
  who?: string
  /** Set on reads: the person asking made this decision. */
  mine?: boolean
  /** Set on reads: a round that still counts has carried this target. */
  told?: boolean
}
export type FeedbackRound = {
  number: number; author: string; at: string; revision: number; note?: string
  entries: Omit<FeedbackEntry, 'round'>[]
  receivedAt?: string; receivedBy?: string; withdrawnAt?: string
  /** A round of changes tried on a web page, and when the assistant said it had written them into the code. */
  edits?: boolean
  doneAt?: string
  who?: string; mine?: boolean
}
export type Feedback = { entries: FeedbackEntry[]; rounds: FeedbackRound[]; votes?: Vote[] }

/** Whether an answer still stands beside what the text says now. A later change in the text, undo included, replaces it.
 * Someone who may only comment never writes into the text, so their answer also outlasts an emptied one. */
export const stands = (entry: { value: unknown; text?: string | null }, written: string | null) =>
  written === (entry.text ?? null) || written === null && entry.value !== entry.text

/** Page code names its own values, so they get a smaller share and cannot use up the room for reviews. */
export const feedbackLimits = { entries: 1000, values: 200, edits: 300, value: 2048, note: 1000 }
const kinds = ['pick', 'answer', 'verdict', 'cell', 'values', 'edit']

/** Undefined when the shape is right, otherwise what to change. */
export function feedbackProblem(target: unknown, kind: unknown, value: unknown, note: unknown): string | undefined {
  if (typeof target !== 'string' || target.length > 128 || !target.split('/').every(part => kind === 'answer' ? part.trim() : isReference(part))) return 'target 请填写内容块的 id。'
  if (!kinds.includes(String(kind))) return 'kind 可用 ' + kinds.join('、') + '。'
  const parts = target.split('/').length
  if (parts !== (kind === 'cell' ? 3 : kind === 'values' || kind === 'edit' ? 2 : 1)) return kind === 'cell' ? 'target 请写成 表格/行/列。' : 'target 格式无效。'
  if (note !== undefined && (typeof note !== 'string' || note.length > feedbackLimits.note)) return '说明最多 ' + feedbackLimits.note + ' 个字。'
  if (value === undefined) return '请填写 value，清除时写 null。'
  if (new TextEncoder().encode(JSON.stringify(value)).length > feedbackLimits.value) return '内容最多 2 KiB。'
  if (value === null) return
  if (kind === 'edit') return editProblem(target, value)
  if (kind === 'pick' && !isReference(value)) return '请填写方案的 id。'
  if (kind === 'answer' && (typeof value !== 'string' || !value.trim() || value.length > 200)) return '答案为 1 至 200 个字。'
  if (kind === 'cell' && typeof value === 'object' && (Object.keys(value).length !== 1 || !('cleared' in value))) return '单元格请填写文字、数字或 true/false。'
  if (kind === 'verdict') {
    const { result, seen } = value as { result?: unknown; seen?: unknown }
    if (!['pass', 'reject', 'waive'].includes(String(result)) || typeof seen !== 'string' || seen.length > 20) return '结论可用 pass、reject、waive。'
  }
}
