import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Feedback, FeedbackEntry, FeedbackKind, FeedbackRound } from '../src/feedback'
import type { Room } from '../src/domain'
import { client, messageFor, type StudioProps } from './session'

/** Decisions people make on a work. Every block reads and writes the same list, so two people see one answer. */
export type Review = {
  room?: Room
  canDecide: boolean
  loaded: boolean
  entry: (target: string) => FeedbackEntry | undefined
  /** `text` is what an inline choice reads in the document after this pick. */
  decide: (target: string, kind: FeedbackKind, value: unknown, note?: string, text?: string | null) => Promise<boolean>
  /** A block says whether it still waits for a person. */
  track: (target: string, waiting: boolean) => () => void
}
const none: Review = { canDecide: false, loaded: false, entry: () => undefined, decide: async () => false, track: () => () => {} }
export const ReviewContext = createContext<Review>(none)

export function useReview(session: StudioProps, presenting: boolean) {
  const { room, access, feedbackTick, commentsTick, reviewTick, author } = session
  const [state, show] = useState<Feedback>()
  const [spoken, hear] = useState<string[]>([])
  const [error, report] = useState('')
  const [pending, wait] = useState(false)
  const [waiting, count] = useState<ReadonlyMap<string, boolean>>(new Map())
  const sending = useRef(0)
  const canDecide = !!room && access !== 'read'

  const load = useCallback(() => room ? client.feedback(room).then(show) : Promise.resolve(), [room])
  useEffect(() => {
    // An answer on its way out would flicker back to the old one.
    if (!sending.current) load().catch(error => report(messageFor(error)))
  }, [load, feedbackTick, reviewTick])
  const used = waiting.size > 0 || !!state?.entries.length || !!state?.rounds.length
  useEffect(() => {
    if (room && used) client.comments(room).then(list => hear(list.filter(item => !item.agent).map(item => item.createdAt)), () => {})
  }, [room, used, commentsTick, reviewTick])

  const decide = useCallback(async (target: string, kind: FeedbackKind, value: unknown, note?: string, text?: string | null) => {
    if (!room || !canDecide) return false
    report('')
    sending.current++
    // Show the choice at once. The saved list replaces it, including after a refusal.
    show(old => old && { ...old, entries: [...old.entries.filter(item => item.target !== target),
      ...(value === null ? [] : [{ target, kind, value, note, text, author, at: new Date().toISOString(), revision: 0 }])] })
    try {
      await client.decide(room, target, kind, value, { note, author, text })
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
  const entries = useMemo(() => new Map(state?.entries.map(item => [item.target, item])), [state])
  const context = useMemo<Review>(() => ({ room, canDecide: canDecide && !presenting, loaded: !!state, entry: target => entries.get(target), decide, track }),
    [room, canDecide, presenting, state, entries, decide, track])
  const last: FeedbackRound | undefined = state?.rounds.findLast(round => !round.withdrawnAt)
  const told = new Set(state?.rounds.filter(round => !round.withdrawnAt).flatMap(round => round.entries.map(item => item.target)))
  // An answer picked and then undone leaves nothing to tell.
  const undone = (item: FeedbackEntry) => item.kind === 'answer' && waiting.get(item.target) && !told.has(item.target)
  return {
    context, error, pending, canDecide, last,
    unsent: state?.entries.filter(item => item.round === undefined && !undone(item)) ?? [],
    talked: used ? spoken.filter(at => at > (last?.at ?? '')).length : 0,
    open: [...waiting.values()].filter(Boolean).length,
    used,
    submit: (note: string) => act(room => client.submitFeedback(room, { note: note || undefined, author })),
    withdraw: (round: number) => act(room => client.withdrawFeedback(room, round)),
    dismiss: () => report(''),
  }
}
