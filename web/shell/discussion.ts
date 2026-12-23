import { useEffect, useMemo, useState } from 'react'
import { client, messageFor, type StudioProps } from '../session'
import { drop, readTalk, settle, useTalk, type Said } from '../talk'

/** The panel, the page margin and the card under the words show the same threads. */
export function useDiscussion(session: StudioProps) {
  const { room, reviewTick, author } = session
  const { items: comments, error: unread } = useTalk(room?.id)
  const [refused, report] = useState('')
  useEffect(() => { if (room) readTalk(room.id, () => client.comments(room), reviewTick) }, [room, reviewTick])

  const send = (item: Said) => void settle(room!.id, item,
    () => client.comment(room!, item.text, { id: item.id, author, parentId: item.parentId ?? undefined, anchor: item.anchor }),
    error => ({ ...item, failed: messageFor(error) }))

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
    comments, names, error: refused || (unread ? messageFor(unread) : ''),
    retry: () => { report(''); if (room) readTalk(room.id, () => client.comments(room)) },
    /** It stands in the list at once. Its number is chosen here, so sending it again cannot make a second one. */
    post: (text: string, to: { parentId?: string; anchor?: string }) => {
      const id = crypto.randomUUID()
      send({ id, text, author: author || '协作者', parentId: to.parentId ?? null, anchor: to.anchor || undefined, resolved: false, mentions: [], createdAt: new Date().toISOString(), revision: 0 })
      return id
    },
    resolve: (item: Said) => {
      report('')
      void settle(room!.id, { ...item, resolved: !item.resolved }, () => client.resolve(room!, item.id, !item.resolved),
        error => { report(messageFor(error)); return item })
    },
    unsent: { again: send, drop: (item: Said) => drop(room!.id, item.id) },
  }
}

/** Open threads, for the marks a board keeps on their places while the panel is shut. */
export function useThreads({ room, reviewTick }: StudioProps, on: boolean) {
  const { items } = useTalk(on ? room?.id : undefined)
  useEffect(() => { if (room && on) readTalk(room.id, () => client.comments(room), reviewTick) }, [room, on, reviewTick])
  return useMemo(() => items?.filter(item => !item.parentId && !item.resolved), [items])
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
