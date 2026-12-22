import { useEffect, useMemo, useRef, useState } from 'react'
import { RequestError, type Room } from '../../sdk/client'
import { editProblem, type EditValue } from '../../src/edit'
import { feedbackLimits } from '../../src/feedback'
import { client, messageFor } from '../session'
import { hold } from '../shell/leaving'

/** One property tried on one element, with who did it. `round` says it has been handed to an assistant. */
export type Shared = { value: EditValue; author: string; mine: boolean; round?: number; local?: boolean }
export type Write = [target: string, value: EditValue | null]
const size = (value: EditValue) => new TextEncoder().encode(JSON.stringify(value)).length
const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

/** What everyone is trying on this page, kept with the work's review so it outlives a reload. */
export function useShared(room: Room | undefined, wanted: boolean, tick: number, author: string) {
  const [kept, keep] = useState(new Map<string, Shared>())
  const [drawn, redraw] = useState(0)
  const [problem, report] = useState('')
  // Rounds no assistant has read yet, and the newest one if it can still be taken back.
  const [handed, note] = useState<{ unread: Set<number>; newest?: number }>({ unread: new Set() })
  // Changes on their way. What is here shows at once, over what was last read.
  const queue = useRef(new Map<string, EditValue | null>())
  // Too long to share, or a work that is not saved anywhere yet. These stay in this browser.
  const local = useRef(new Map<string, EditValue>())
  const sending = useRef<Promise<void>>(undefined), reading = useRef(0)
  const latest = useRef({ room, author })
  latest.current = { room, author }

  async function read() {
    const turn = ++reading.current, at = latest.current.room
    if (!at) return
    const { entries, rounds } = await client.trials(at)
    if (turn !== reading.current || at !== latest.current.room) return
    const unread = new Set(rounds.filter(round => !round.receivedAt && !round.withdrawnAt).map(round => round.number))
    const last = rounds.findLast(round => !round.withdrawnAt)
    note({ unread, newest: last?.edits && unread.has(last.number) ? last.number : undefined })
    keep(new Map(entries.flatMap(entry => entry.kind === 'edit' && !editProblem(entry.target, entry.value)
      ? [[entry.target, { value: entry.value as EditValue, author: entry.author, mine: !!entry.mine, round: entry.round }] as const] : [])))
  }
  useEffect(() => { if (wanted) read().catch(error => report(messageFor(error))) }, [room, wanted, tick])

  // A drag writes many times a second. Only the newest of each waits, and they go one by one.
  async function drain() {
    await pause(250)
    let failures = 0
    while (queue.current.size) {
      const [target, value] = queue.current.entries().next().value!
      try {
        await client.decide(latest.current.room!, target, 'edit', value, { author: latest.current.author })
        report('')
        failures = 0
        // A read that started before this write would put the old value back.
        reading.current++
        keep(old => {
          const next = new Map(old)
          if (value) next.set(target, { value, author: latest.current.author, mine: true })
          else next.delete(target)
          return next
        })
      } catch (error) {
        report(messageFor(error))
        const refused = error instanceof RequestError && error.status >= 400 && error.status < 500 && error.status !== 429
        if (!refused && ++failures < 5) { await pause(2000); continue }
        // What the room would not take stays here, and says so.
        if (value) local.current.set(target, value)
      }
      if (queue.current.get(target) === value) queue.current.delete(target)
      redraw(n => n + 1)
    }
    sending.current = undefined
    await read().catch(() => {})
  }

  function write(changes: Write[]) {
    for (const [target, value] of changes) {
      local.current.delete(target)
      if (value && (!latest.current.room || size(value) > feedbackLimits.value || editProblem(target, value))) {
        local.current.set(target, value)
        // A shorter version typed on the way here must not come back as what was meant.
        if (latest.current.room && (kept.has(target) || queue.current.has(target))) queue.current.set(target, null)
      } else if (latest.current.room) queue.current.set(target, value)
    }
    redraw(n => n + 1)
    // Closing the page while something is on its way asks first.
    if (queue.current.size) sending.current ??= hold(drain())
  }

  const entries = useMemo(() => {
    const all = new Map(kept)
    for (const [target, value] of queue.current) {
      if (value) all.set(target, { value, author, mine: true })
      else all.delete(target)
    }
    for (const [target, value] of local.current) all.set(target, { value, author, mine: true, local: !!latest.current.room })
    return all
  }, [kept, drawn, author])
  // What the room does not hold would go with the page. The browser asks first.
  const stuck = local.current.size > 0
  useEffect(() => {
    if (!stuck) return
    const ask = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    addEventListener('beforeunload', ask)
    return () => removeEventListener('beforeunload', ask)
  }, [stuck])

  async function takeBack() {
    if (!handed.newest) return
    try {
      await client.withdrawFeedback(latest.current.room!, handed.newest)
      report('')
    } catch (error) {
      report(messageFor(error))
    }
    await read().catch(() => {})
  }

  return { entries, write, problem, read, handed, takeBack, flush: () => sending.current ?? Promise.resolve() }
}
export type SharedEdits = ReturnType<typeof useShared>
