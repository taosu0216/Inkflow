import { useEffect, useState } from 'react'
import type { Awareness } from 'y-protocols/awareness'
import { client } from '../../session'
import type { RoomSummary } from '../../../src/platform'
import type { Workspace } from '../toolbar'
import { agentLogo } from '../logos'

export type Person = { id?: string; name: string; group: '成员' | '正在这里' | '助手'; hint: string; logo?: string }

/** Members can be told about a mention. Someone who came by link can only be named. */
export function usePeople(room: Workspace['room'], awareness: Awareness | undefined, wanted: boolean) {
  const [members, show] = useState<{ id: string; name: string }[]>([])
  const [here, seat] = useState<{ name: string; agent: boolean }[]>([])
  const id = room?.id, key = room?.key
  useEffect(() => {
    if (!wanted || !id) return
    let current = true
    client.people({ id, key: key ?? '' }).then(({ people }) => { if (current) show(people) }, () => { /* Names already here still work. */ })
    return () => { current = false }
  }, [wanted, id, key])
  useEffect(() => {
    if (!wanted || !awareness) return
    const update = () => seat([...awareness.getStates()].flatMap(([client, state]) => client !== awareness.clientID && state.user?.name ? [{ name: String(state.user.name), agent: !!state.user.agent }] : []))
    update()
    awareness.on('change', update)
    return () => awareness.off('change', update)
  }, [wanted, awareness])
  const known = new Set(members.map(member => member.name)), agents = new Set(here.filter(item => item.agent).map(item => item.name))
  return [
    ...members.map((member): Person => ({ ...member, group: '成员', hint: '对方会在侧边栏「Inbox」里看到' })),
    ...[...new Set(here.filter(item => !item.agent && !known.has(item.name)).map(item => item.name))].map((name): Person => ({ name, group: '正在这里', hint: '通过链接加入，不会收到提醒' })),
    ...[...agents, 'AI 助手'].map((name): Person => ({ id: 'agent', name, group: '助手', hint: '助手下次读取这件作品时会看到这一段', logo: agentLogo(name) })),
  ]
}

type Work = { id: string; title: string; kind: RoomSummary['kind'] }
/** Works of the reader's own space, by title or by the words in them. Someone who came by link has none. */
export function useWorks(query: string | undefined, room?: string) {
  const [works, show] = useState<Work[]>([])
  useEffect(() => {
    if (query === undefined || !room) return show([])
    let current = true
    const timer = setTimeout(() => (query.trim() ? client.search(query.trim()) : client.rooms()).then(({ rooms }) => { if (current) show(rooms.filter(item => item.id !== room).slice(0, query.trim() ? 6 : 4)) }, () => { if (current) show([]) }), query ? 200 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [query, room])
  return works
}

export function findPeople(query: string, people: Person[]) {
  const text = query.trim().toLowerCase()
  const words = (name: string) => name.toLowerCase().split(/[\s._-]+/)
  return people.filter(({ name }) => !text || name.toLowerCase().includes(text) || words(name).some(word => word.startsWith(text)))
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(text)) - Number(a.name.toLowerCase().startsWith(text))).slice(0, 40)
}
