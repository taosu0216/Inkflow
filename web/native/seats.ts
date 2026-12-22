import { useSyncExternalStore } from 'react'

export type Doing = 'type' | 'drag' | 'edit' | 'read' | 'comment'
export type Seat = { id: number; name: string; color: string; agent: boolean; doing?: Doing }
export const doingWords: Record<Doing, string> = { type: '正在输入', drag: '正在移动内容', edit: '正在改', read: '正在看', comment: '正在看评论' }

// The open editor knows who is here. Panels outside it read the same list.
let seats: Seat[] = []
const readers = new Set<() => void>()
export function publishSeats(next: Seat[]) { seats = next; readers.forEach(read => read()) }
export const useSeats = () => useSyncExternalStore(read => { readers.add(read); return () => readers.delete(read) }, () => seats)
