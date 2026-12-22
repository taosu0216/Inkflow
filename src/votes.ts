import { isReference } from './review.ts'

/** Everyone who may comment has a vote of their own. A decision in feedback.ts is one answer for the whole work. */
export type Vote = { poll: string; options: string[]; name: string; at: string
  /** Cast while the poll was anonymous, or in a poll that is anonymous now. It has no name and no time. */
  anonymous?: boolean
  /** Who voted, from the connection and never from the name. Only the room sees it. */
  who?: string
  /** Set on reads: the person asking cast this vote. */
  mine?: boolean }
export type Poll = { id: string; question: string; options: { id: string; label: string }[]; multiple: boolean; closed: boolean; anonymous: boolean }
export const voteLimits = { options: 20, polls: 200, voters: 500 }

type Fields = Record<string, any>
const words = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value)
  ? value.map(run => run?.text ?? (run?.mention ? '@' + run.mention.name : run?.work ? '《' + run.work.title + '》' : run?.date ?? ' ')).join('') : ''

/** Every poll in a document's blocks, wherever it stands. */
export function pollsIn(value: unknown, found: Poll[] = []): Poll[] {
  if (Array.isArray(value)) value.forEach(item => pollsIn(item, found))
  else if (value && typeof value === 'object') {
    const block = value as Fields
    if (block.type === 'poll' && Array.isArray(block.options)) {
      found.push({ id: String(block.id), question: words(block.question).trim(), multiple: !!block.multiple, closed: !!block.closed, anonymous: !!block.anonymous,
        options: block.options.map((option: Fields, index: number) => ({ id: String(option.id), label: words(option.text).trim() || '第 ' + (index + 1) + ' 项' })) })
    } else Object.values(block).forEach(item => pollsIn(item, found))
  }
  return found
}

/** Undefined when this vote can be cast, otherwise why not. */
export function voteProblem(blocks: unknown, target: unknown, value: unknown): string | undefined {
  if (!isReference(target)) return 'target 请填写投票的 id。'
  const poll = pollsIn(blocks).find(item => item.id === target)
  if (!poll) return '文档里没有这个投票。'
  if (poll.closed) return '投票已经结束。'
  if (value === null) return
  if (!Array.isArray(value) || !value.length || new Set(value).size !== value.length || !value.every(id => poll.options.some(option => option.id === id))) return '请选择这个投票里的选项。'
  if (value.length > 1 && !poll.multiple) return '这个投票只能选一项。'
}

/** What one person may know about the votes. Names and times of anonymous ones stay in the room, and they
 * come in the order of the options, so their place in the list says nothing about when they were cast. */
export function shownVotes(blocks: unknown, votes: Vote[], asking: string[]): Vote[] {
  const polls = new Map(pollsIn(blocks).map(poll => [poll.id, poll]))
  const named: Vote[] = [], unnamed: Vote[] = []
  for (const { who, ...vote } of votes) {
    const poll = polls.get(vote.poll)
    // The votes of a poll that has left the document are not shown: nothing says any more whether they were public.
    if (!poll) continue
    const mine = !!who && asking.includes(who)
    if (!poll.anonymous && !vote.anonymous) { named.push({ ...vote, mine }); continue }
    const order = poll.options.map(option => option.id)
    unnamed.push({ poll: vote.poll, options: [...vote.options].sort((a, b) => order.indexOf(a) - order.indexOf(b)), name: '', at: '', anonymous: true, mine })
  }
  const place = (vote: Vote) => vote.options.map(id => String(polls.get(vote.poll)!.options.findIndex(option => option.id === id)).padStart(2, '0')).join()
  return [...named, ...unnamed.sort((a, b) => place(a).localeCompare(place(b)))]
}

/** What a poll came to, in words an assistant can use. Votes for an option that has since gone are left out. */
export const tally = (blocks: unknown, votes: Vote[]) => pollsIn(blocks).map(poll => {
  const cast = votes.filter(vote => vote.poll === poll.id)
  return { id: poll.id, question: poll.question, ...(poll.closed && { closed: true }), ...(poll.anonymous && { anonymous: true }), voters: cast.length,
    options: poll.options.map(option => {
      const chose = cast.filter(vote => vote.options.includes(option.id))
      return { id: option.id, label: option.label, votes: chose.length, ...(!poll.anonymous && { by: chose.map(vote => vote.anonymous ? '匿名' : vote.name) }) }
    }) }
})
