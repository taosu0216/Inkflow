import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { feedbackProblem, type Feedback, type FeedbackEntry, type FeedbackKind, type FeedbackRound } from '../src/feedback'
import type { Vote } from '../src/votes'
import type { Project, Room } from '../src/domain'
import { describeDecisions, outdatedCell, unfit, written } from '../src/decisions'
import { decisionBlocks } from '../src/native'
import { client, messageFor, type StudioProps } from './session'
import { readTalk, useTalk } from './talk'

/** Decisions people make on a work. Every block reads and writes the same list, so two people see one answer. */
export type Review = {
  room?: Room
  canDecide: boolean
  loaded: boolean
  entry: (target: string) => FeedbackEntry | undefined
  /** `text` is what an inline choice reads in the document after this pick. */
  decide: (target: string, kind: FeedbackKind, value: unknown, note?: string, text?: string | null) => Promise<boolean>
  /** Everyone's votes in a poll. Undefined where votes are not shown, as on a public page. */
  votes: (poll: string) => Vote[] | undefined
  /** `anonymous` is what the voter's page showed when the vote was cast. */
  vote: (poll: string, options: string[] | null, anonymous?: boolean) => Promise<boolean>
  /** Reads the decisions and votes again. */
  refresh: () => void
  /** A block says whether it still waits for a person. */
  track: (target: string, waiting: boolean) => () => void
}
const none: Review = { canDecide: false, loaded: false, entry: () => undefined, decide: async () => false, votes: () => undefined, vote: async () => false, refresh: () => {}, track: () => () => {} }
export const ReviewContext = createContext<Review>(none)

/** A value in any other shape, stored by an older version or by hand, is left out rather than drawn. */
const usable = (entry: FeedbackEntry) => !feedbackProblem(entry.target, entry.kind, entry.value, entry.note)

const parsed = new WeakMap<Project, unknown[]>()
function blocksIn(project: Project) {
  let found = parsed.get(project)
  if (!found) {
    try { found = decisionBlocks(project) } catch { found = [] }
    parsed.set(project, found)
  }
  return found
}

const text = (value: unknown) => value === null || value === undefined || value === '' ? '空' : typeof value === 'string' ? value : JSON.stringify(value)
/** What one decision will tell the agent, in the words the page uses. */
function summarize(blocks: unknown, unsent: FeedbackEntry[], all: FeedbackEntry[]) {
  return describeDecisions(blocks, unsent, all).map((said, index) => {
    const entry = unsent[index], item = said as Record<string, unknown>
    const [place, change] = entry.kind === 'pick' ? [item.question, item.picked === null ? '取消选择' : item.label ?? item.picked]
      : entry.kind === 'answer' ? [item.question, item.answer ?? '取消选择']
      : entry.kind === 'verdict' ? [item.claim, item.verdict]
      // A table without a title is known only by its id, which means nothing to a person.
      : entry.kind === 'cell' ? [[item.table === entry.target.split('/')[0] ? '数据表' : item.table, item.name ?? item.row, item.column].join(' · '),
        item.reverted ? '改回原值 ' + text(item.after) : text(item.before) + ' 改为 ' + text(item.after)]
      : [item.name, entry.value === null ? '清除' : JSON.stringify(entry.value)]
    return { key: entry.target, place: String(place ?? entry.target), change: String(change), note: entry.note, author: entry.author }
  })
}

export function useReview(session: StudioProps, presenting: boolean) {
  const { room, access, feedbackTick, reviewTick, author } = session
  const [state, show] = useState<Feedback>()
  const [error, report] = useState('')
  const [pending, wait] = useState(false)
  const [waiting, count] = useState<ReadonlyMap<string, boolean>>(new Map())
  const sending = useRef(0)
  const canDecide = !!room && access !== 'read'
  const first = useRef<Promise<unknown>>(undefined)

  const load = useCallback(() => {
    if (!room) return Promise.resolve()
    const read = client.feedback(room).then(show)
    first.current ??= read.catch(() => {})
    return read
  }, [room])
  useEffect(() => {
    // An answer on its way out would flicker back to the old one.
    if (!sending.current) load().catch(error => report(messageFor(error)))
  }, [load, feedbackTick, reviewTick])
  const used = waiting.size > 0 || !!state?.entries.length || !!state?.rounds.length
  const { items } = useTalk(room?.id)
  useEffect(() => { if (room && used) readTalk(room.id, () => client.comments(room), reviewTick) }, [room, used, reviewTick])
  const spoken = useMemo(() => items?.filter(item => !item.agent && !item.sending && !item.failed).map(item => item.createdAt) ?? [], [items])

  const decide = useCallback(async (target: string, kind: FeedbackKind, value: unknown, note?: string, text?: string | null) => {
    if (!room || !canDecide) return false
    report('')
    sending.current++
    // Show the choice at once. The saved list replaces it, including after a refusal.
    show(old => old && { ...old, entries: [...old.entries.filter(item => item.target !== target),
      ...(value === null ? [] : [{ target, kind, value, note, text, author, mine: true, at: new Date().toISOString(), revision: 0 }])] })
    try {
      // The first read is what tells this browser apart from others on the same link.
      await first.current
      await client.decide(room, target, kind, value, { note, author, text })
      return true
    } catch (error) {
      report(messageFor(error))
      return false
    } finally {
      if (!--sending.current) await load().catch(() => {})
    }
  }, [room, canDecide, author, load])

  const vote = useCallback(async (poll: string, options: string[] | null, anonymous?: boolean) => {
    if (!room || !canDecide) return false
    report('')
    sending.current++
    show(old => {
      if (!old) return old
      const votes = old.votes ?? [], at = votes.findIndex(item => item.poll === poll && item.mine)
      const hidden = anonymous || votes[at]?.anonymous
      const cast = options && { poll, options, mine: true, ...hidden ? { name: '', at: '', anonymous: true } : { name: author, at: new Date().toISOString() } }
      return { ...old, votes: at < 0 ? cast ? [...votes, cast] : votes : votes.flatMap((item, index) => index !== at ? [item] : cast ? [cast] : []) }
    })
    try {
      await first.current
      await client.vote(room, poll, options, anonymous ? undefined : author, anonymous)
      return true
    } catch (error) {
      report(messageFor(error))
      return false
    } finally {
      if (!--sending.current) await load().catch(() => {})
    }
  }, [room, canDecide, author, load])

  const act = async (run: (room: Room) => Promise<unknown>) => {
    if (!room || pending) return false
    wait(true)
    report('')
    try {
      await run(room)
      return true
    } catch (error) {
      report(messageFor(error))
      return false
    } finally {
      await load().catch(() => {})
      wait(false)
    }
  }

  const track = useCallback((target: string, open: boolean) => {
    count(old => new Map(old).set(target, open))
    return () => count(old => { const next = new Map(old); next.delete(target); return next })
  }, [])
  const entries = useMemo(() => new Map(state?.entries.filter(usable).map(item => [item.target, item])), [state])
  const refresh = useCallback(() => { if (!sending.current) void load().catch(() => {}) }, [load])
  const context = useMemo<Review>(() => ({ room, canDecide: canDecide && !presenting, loaded: !!state, entry: target => entries.get(target), decide, track, vote, refresh,
    votes: poll => state ? (state.votes ?? []).filter(item => item.poll === poll) : undefined }),
    [room, canDecide, presenting, state, entries, decide, track, vote, refresh])
  const last: FeedbackRound | undefined = state?.rounds.findLast(round => !round.withdrawnAt)
  // An answer picked and then undone leaves nothing to tell.
  const undone = (item: FeedbackEntry) => item.kind === 'answer' && waiting.get(item.target) && !item.told
  // A choice on a block that has left the page is not sent, so it does not ask to be. Every block on the page says it is there.
  const gone = (item: FeedbackEntry) => ['pick', 'verdict', 'answer'].includes(item.kind) && !waiting.has(item.target)
  const drafts = [...entries.values()].filter(item => item.round === undefined && !undone(item) && !gone(item))
  // Reading the document costs something, and it changes while people type. Only a cell draft needs it here.
  const blocks = drafts.some(item => item.kind === 'cell') ? blocksIn(session.draft) : []
  // The same as the room leaves out, so the bar counts what will be sent.
  const unsent = drafts.filter(item => !unfit(blocks, item) && !outdatedCell(item, written(blocks, item.target)))
  return {
    context, error, pending, canDecide, last,
    mine: unsent.filter(item => item.mine), others: unsent.filter(item => !item.mine),
    editor: access === 'edit',
    describe: (items: FeedbackEntry[]) => summarize(blocksIn(session.draft), items, [...entries.values()]),
    talked: used ? spoken.filter(at => at > (state?.rounds.findLast(round => !round.withdrawnAt && !round.edits)?.at ?? '')).length : 0,
    open: [...waiting.values()].filter(Boolean).length,
    used,
    submit: (note: string, all: boolean) => act(room => {
      const details = { note: note || undefined, author, ...(all && { all }) }
      return client.submitFeedback(room, details)
    }),
    withdraw: (round: number) => act(room => client.withdrawFeedback(room, round)),
    dismiss: () => report(''),
  }
}
