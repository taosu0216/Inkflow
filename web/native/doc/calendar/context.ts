import { createContext, useContext } from 'react'
import type { CalendarItem, Who } from '../../../../src/calendar'
import type { Person } from '../people'
import type { Store } from './store'

/** A place to write. Minutes from midnight; without them the todo takes the whole day. */
export type Slot = { date: string; start?: number; finish?: number }
/** `pop` marks what is open inside the window of one day, apart from the same day on the grid. */
export type Draft = { kind: 'draft'; slot: Slot; text: string; who?: Who; pop?: boolean; turn: number }
/** `view` and `date` tell apart the places where one item is drawn more than once. */
export type Chosen = { kind: 'item'; id: string; view: 'grid' | 'day'; date: string; text?: string; panel?: 'who' | 'when'; typing: boolean }
export type Open = Draft | Chosen
export type Cursor = { date: string; hour?: number }

export type Calendar = {
  id: string
  items: CalendarItem[]
  editing: boolean
  today: string
  now: number
  narrow: boolean
  store: Store
  open?: Open
  /** Saves what was being written, then opens something else or nothing. */
  show: (next?: Open) => void
  write: (change: (open: Open) => Open) => void
  cursor: Cursor
  point: (cursor: Cursor) => void
  /** Moves the keyboard to a day box, so it is never left on the page itself. */
  focus: (cursor: Cursor) => void
  people: Person[]
  /** Loads names only once somebody needs them. */
  wantPeople: () => void
  /** Where menus and bars are drawn, so the text column cannot clip them. */
  host: HTMLElement | null
  peek: (date: string, anchor: HTMLElement) => void
  /** Where the chosen item is drawn now. */
  hold: (element: HTMLElement) => void
  /** Follows the chosen item to another day. */
  moved: (date: string) => void
  /** A drag in progress shows its result before it is written. */
  press: (event: React.PointerEvent, item: CalendarItem, date: string, mode: 'move' | 'days' | 'time', done: (dragged: boolean) => void) => void
}

export const CalendarContext = createContext<Calendar | null>(null)
export const useCalendar = () => useContext(CalendarContext)!
