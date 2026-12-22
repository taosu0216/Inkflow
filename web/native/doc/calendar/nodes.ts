import { Node } from '@tiptap/core'
import { calendarLine, settleItem } from '../../../../src/calendar.ts'

const text = (name: string, fallback: string | null = null) => ({
  default: fallback,
  parseHTML: (node: HTMLElement) => node.getAttribute('data-' + name) ?? fallback,
  renderHTML: (attrs: Record<string, unknown>) => attrs[name] ? { ['data-' + name]: attrs[name] } : {},
})

const line = (attrs: Record<string, any>) => attrs.date ? calendarLine(settleItem(attrs, attrs.date), true) : String(attrs.text)

/** One todo. Each field is its own attribute, so changes made at once to different fields all stay. */
export const CalendarItemNode = Node.create({
  name: 'calendarItem', atom: true, selectable: false,
  addAttributes: () => ({
    // A copy is another todo, so it gets a name of its own.
    id: text('id'), text: text('text', ''), date: text('date'), end: text('end'), start: text('start'), finish: text('finish'),
    done: { default: false, parseHTML: node => node.hasAttribute('data-done'), renderHTML: a => a.done ? { 'data-done': '' } : {} },
    who: {
      default: null,
      parseHTML: node => node.dataset.who ? { name: node.dataset.who, ...node.dataset.person && { id: node.dataset.person } } : null,
      renderHTML: a => a.who ? { 'data-who': a.who.name, ...a.who.id && { 'data-person': a.who.id } } : {},
    },
    since: { default: null, rendered: false },
  }),
  parseHTML: () => [{ tag: 'div[data-type="calendar-item"]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-type': 'calendar-item' }, line(node.attrs)],
  renderText: ({ node }) => line(node.attrs),
})

/** The todos are its content. Its own view draws them on a grid, so the text caret never goes inside. */
export const CalendarNode = Node.create({
  name: 'calendar', group: 'block', content: 'calendarItem*', atom: true, isolating: true, defining: true, draggable: true,
  addAttributes: () => ({ id: text('id'), span: text('span', 'week'), from: text('from') }),
  parseHTML: () => [{ tag: 'div[data-type="calendar"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-type': 'calendar' }, 0],
})

export const calendarPlainNodes = [CalendarItemNode, CalendarNode]
