import { useSyncExternalStore } from 'react'
import type { RoomComment } from '../src/room/types'

/** A comment as this page knows it. One just written is shown before the site has answered. */
export type Said = RoomComment & { sending?: true; failed?: string }
type Talk = {
  items?: Said[]
  error?: unknown
  /** What was heard while the list was on its way. The list may be older. */
  heard: Map<string, RoomComment>
  reading: boolean
  /** The connection the list was read under. Only a new one can have missed something. */
  tick?: number
  watchers: Set<() => void>
}

const talks = new Map<string, Talk>()
function talkOf(room: string) {
  let talk = talks.get(room)
  if (!talk) talks.set(room, talk = { heard: new Map(), reading: false, watchers: new Set() })
  return talk
}
const changed = (talk: Talk) => talk.watchers.forEach(tell => tell())

function put(talk: Talk, item: Said) {
  const items = talk.items ?? []
  talk.items = items.some(old => old.id === item.id) ? items.map(old => old.id === item.id ? item : old) : [...items, item]
  changed(talk)
}

/** A comment, or a change to one, came over the live connection. True when this page has it already, as with its own. */
export function hear(room: string, comment: RoomComment) {
  const talk = talkOf(room)
  if (talk.reading) talk.heard.set(comment.id, comment)
  // Without the list, one comment alone would look like all of them.
  const known = !!talk.items?.some(item => item.id === comment.id)
  if (talk.items) put(talk, comment)
  return known
}

/** Every place that shows the comments of a work shares one list, read once for each connection. */
export function readTalk(room: string, read: () => Promise<RoomComment[]>, tick?: number) {
  const talk = talkOf(room)
  if (tick !== undefined && talk.tick === tick) return
  if (tick !== undefined) talk.tick = tick
  const asked = talk.tick
  talk.heard.clear()
  talk.reading = true
  read().then(list => {
    if (talk.tick !== asked) return
    const own = new Map(talk.items?.filter(item => item.sending || item.failed).map(item => [item.id, item]))
    const newer = (item: RoomComment) => own.get(item.id)?.sending ? own.get(item.id)! : talk.heard.get(item.id) ?? item
    const known = new Set(list.map(item => item.id)), late = new Map<string, Said>([...talk.heard, ...own])
    talk.items = [...list.map(newer), ...[...late.values()].filter(item => !known.has(item.id))]
    talk.error = undefined
    talk.reading = false
    changed(talk)
  }, error => {
    if (talk.tick !== asked) return
    talk.error = error
    talk.reading = false
    talk.tick = undefined
    changed(talk)
  })
}

/** Shows the change at once and settles it when the site answers. */
export async function settle(room: string, item: Said, run: () => Promise<RoomComment>, undo: (error: unknown) => Said) {
  const talk = talkOf(room), { failed: _, ...now } = item
  put(talk, { ...now, sending: true })
  try {
    const saved = await run()
    if (saved.id !== item.id) drop(room, item.id)
    put(talk, saved)
  } catch (error) {
    // The live connection may have brought it back already, and then only the answer was lost.
    if (talk.items?.find(old => old.id === item.id)?.sending) put(talk, undo(error))
  }
}

export function drop(room: string, id: string) {
  const talk = talkOf(room)
  talk.items = talk.items?.filter(item => item.id !== id)
  changed(talk)
}

const none = () => () => {}
export function useTalk(room?: string) {
  const talk = room ? talkOf(room) : undefined
  const watch = talk ? watching(talk) : none
  return {
    items: useSyncExternalStore(watch, () => talk?.items),
    error: useSyncExternalStore(watch, () => talk?.error),
  }
}
const watches = new WeakMap<Talk, (tell: () => void) => () => void>()
function watching(talk: Talk) {
  let watch = watches.get(talk)
  if (!watch) watches.set(talk, watch = tell => { talk.watchers.add(tell); return () => { talk.watchers.delete(tell) } })
  return watch
}
