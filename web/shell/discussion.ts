import { useEffect, useMemo, useState } from 'react'
import type { RoomComment } from '../../src/room/types'
import { client, messageFor, type StudioProps } from '../session'

/** The panel and the page margin show the same threads. */
export function useDiscussion(session: StudioProps) {
  const { room, commentsTick, reviewTick, author } = session
  const [comments, show] = useState<RoomComment[]>()
  const [error, report] = useState('')
  const [pending, wait] = useState(false)
  const [counter, refresh] = useState(0)

  useEffect(() => {
    if (!room) return
    let current = true
    client.comments(room)
      .then(items => { if (current) { show(items); report('') } })
      .catch(error => { if (current) report(messageFor(error)) })
    return () => { current = false }
  }, [room, commentsTick, reviewTick, counter])

  async function change(run: () => Promise<unknown>) {
    if (!room || pending) return false
    wait(true)
    report('')
    try {
      await run()
      refresh(n => n + 1)
      return true
    } catch (error) {
      report(messageFor(error))
      return false
    } finally {
      wait(false)
    }
  }

  const [members, know] = useState<string[]>([])
  useEffect(() => {
    if (!room || session.access === 'read') return
    let current = true
    client.people(room).then(({ people }) => { if (current) know(people.map(person => person.name)) }, () => { /* People already here can still be named. */ })
    return () => { current = false }
  }, [room, session.access])
  const names = useMemo(() => Array.from(new Set([...members, ...session.names, ...(comments ?? []).map(item => item.author)]))
    .filter(name => name !== author && /^[\p{L}\d_-]+$/u.test(name)), [members, session.names, comments, author])

  return {
    comments, error, pending, names,
    retry: () => refresh(n => n + 1),
    post: (text: string, to: { parentId?: string; anchor?: string }) =>
      change(() => client.comment(room!, text, { author, parentId: to.parentId, anchor: to.anchor || undefined })),
    resolve: (item: RoomComment) => change(() => client.resolve(room!, item.id, !item.resolved)),
  }
}

/** Open threads, for the marks a board keeps on their places while the panel is shut. */
export function useThreads({ room, commentsTick, reviewTick }: StudioProps, on: boolean) {
  const [threads, show] = useState<RoomComment[]>()
  useEffect(() => {
    if (!room || !on) return show(undefined)
    let current = true
    client.comments(room).then(items => { if (current) show(items.filter(item => !item.parentId && !item.resolved)) },
      () => { /* The panel says why comments cannot be read. */ })
    return () => { current = false }
  }, [room, on, commentsTick, reviewTick])
  return threads
}

/** The name being typed after an @, and the people it may mean. An address such as a@b is not a name. */
export function naming(text: string, names: string[]) {
  const typed = /(?:^|[^\w.+-])@([\p{L}\d_-]*)$/u.exec(text)?.[1]
  return typed === undefined ? undefined : { typed, people: names.filter(name => name.toLowerCase().includes(typed.toLowerCase()) && name !== typed).slice(0, 6) }
}

export function when(time: string) {
  const date = new Date(time), minutes = (Date.now() - date.getTime()) / 60000
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return Math.floor(minutes) + ' 分钟前'
  const today = new Date().toDateString() === date.toDateString()
  return date.toLocaleString('zh-CN', today ? { hour: '2-digit', minute: '2-digit' }
    : { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
