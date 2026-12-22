import type { FeedbackEntry, FeedbackRound } from './feedback.ts'
import { fingerprint, reviewBlocks, type ReviewBlock } from './review.ts'

type Fields = Record<string, any>
function choices(value: unknown, found = new Map<string, Fields>()): Map<string, Fields> {
  if (Array.isArray(value)) value.forEach(item => choices(item, found))
  else if (value && typeof value === 'object') {
    const { choice } = value as Fields
    if (choice?.id) found.set(choice.id, choice)
    else Object.values(value).forEach(item => choices(item, found))
  }
  return found
}
const verdicts: Record<string, string> = { pass: '通过', reject: '驳回', waive: '接受不验证' }

/** Decisions in words an agent can act on. An ID alone would make it look the block up again. */
export function describeDecisions(blocks: unknown, entries: Omit<FeedbackEntry, 'round'>[], all = entries) {
  const known = new Map(reviewBlocks(blocks).flatMap((block): [string, ReviewBlock][] => 'id' in block ? [[block.id, block]] : [])), asked = choices(blocks)
  const picks = new Map(all.filter(entry => entry.kind === 'pick').map(entry => [entry.target, entry.value]))
  return entries.map(entry => {
    const { target, kind, value, note, author } = entry, [id, row, column] = target.split('/')
    const more = { ...(note && { note }), by: author }, block = known.get(id)
    if (kind === 'pick') {
      const option = block?.type === 'gallery' ? block.options.find(item => item.id === value) : undefined
      return { target, question: block?.type === 'gallery' ? block.question : undefined, picked: value === null ? null : value, ...(option && { label: option.label }), ...(!block && { removed: true }), ...more }
    }
    if (kind === 'answer') return { target, question: asked.get(target)?.options.join(' / '), answer: value, ...more }
    if (kind === 'verdict') {
      const { result, seen } = (value ?? {}) as Fields
      return { target, claim: block?.type === 'check' ? block.claim : undefined, verdict: value === null ? '收回了结论' : verdicts[result],
        // The person judged older evidence, so the verdict no longer covers what the block shows now.
        ...(value !== null && block?.type === 'check' && fingerprint(block, picks.get(block.design ?? '')) !== seen && { outdated: true }), ...more }
    }
    if (kind === 'cell') {
      const table = block?.type === 'records' ? block : undefined, record = table?.rows.find(item => item.id === row)
      return { target, table: table?.title ?? id, row, ...(record && table && { name: record[table.columns[0].id] ?? row }), column: table?.columns.find(item => item.id === column)?.label ?? column,
        before: record?.[column] ?? null, after: value && typeof value === 'object' ? null : value ?? record?.[column] ?? null, ...more }
    }
    return { target, name: row, value, ...more }
  })
}

export const describeRound = (blocks: unknown, round: FeedbackRound, all?: FeedbackEntry[]) => ({
  round: round.number, by: round.author, at: round.at, ...(round.note && { note: round.note }), decisions: describeDecisions(blocks, round.entries, all),
})
export const pendingRounds = (rounds: FeedbackRound[]) => rounds.filter(round => !round.withdrawnAt && !round.receivedAt)
