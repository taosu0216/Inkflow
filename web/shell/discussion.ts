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

  const names = useMemo(() => Array.from(new Set([...session.names, ...(comments ?? []).map(item => item.author)]))
    .filter(name => name !== author && /^[\p{L}\d_-]+$/u.test(name)), [session.names, comments, author])

  return {
    comments, error, pending, names,
    retry: () => refresh(n => n + 1),
    post: (text: string, to: { parentId?: string; anchor?: string }) =>
      change(() => client.comment(room!, text, { author, parentId: to.parentId, anchor: to.anchor || undefined })),
    resolve: (item: RoomComment) => change(() => client.resolve(room!, item.id, !item.resolved)),
  }
}

export function when(time: string) {
  const date = new Date(time), minutes = (Date.now() - date.getTime()) / 60000
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return Math.floor(minutes) + ' 分钟前'
  const today = new Date().toDateString() === date.toDateString()
  return date.toLocaleString('zh-CN', today ? { hour: '2-digit', minute: '2-digit' }
    : { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
