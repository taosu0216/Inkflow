/** Whatever the page says is checked here for shape, length and range before the studio draws or keeps it. */
export type Box = { x: number; y: number; w: number; h: number }
export type Ref = { selector: string; said: string }
/** One step down from the body: tag, place among siblings of that tag, how many there are, id and classes. */
export type Step = [string, number, number, string, string]
/** What an element stands among: its parent, what stood where at first, and where each is now. */
export type Seat = {
  parent: Ref; tag: string; classes: string; trail: Step[]; component: string; display: string; direction: string
  kids: string[]; order: number[]; at: number
  /** Places in the present order that can be seen, and their boxes. */
  visible: number[]; boxes: Box[]
}
export type Detail = {
  tag: string; words: string; box: Box; svg: boolean; text: boolean; plain: boolean
  trail: Step[]; link: string
  /** The React components around it, from the inside out. */
  component: string
  seat: Seat | null; inner: Box[]; picture: boolean
  kids: number; alike: number; parent: { display: string; direction: string }
  style: Record<string, string>
}
export type Writing = Box & {
  family: string; size: string; weight: string; slant: string; line: string; spacing: string
  align: string; transform: string; color: string; back: string; value: string
}
export type Tokens = { sizes: number[]; spaces: number[]; radii: number[]; colors: string[] }
export type Report =
  | { type: 'state'; seq: number; hover: Box | null; picked: (Detail | null)[]; group: Box[]; writing: Writing | null }
  | { type: 'ref'; id: number; ref: Ref | null; deeper: boolean; index?: number }
  | ({ type: 'tokens' } & Tokens)
  | { type: 'where'; id: number; x: number; y: number }
  | { type: 'missing'; selectors: string[] }

type Raw = Record<string, unknown>
const record = (value: unknown): Raw => value && typeof value === 'object' ? value as Raw : {}
const list = (value: unknown, most: number): unknown[] => Array.isArray(value) ? value.slice(0, most) : []
const text = (value: unknown, most: number) => typeof value === 'string' ? value.slice(0, most).replace(/[\u0000-\u001f\u007f]+/g, ' ') : ''
const number = (value: unknown, low = -1e7, high = 1e7) => typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : 0
const matching = (value: unknown, pattern: RegExp, otherwise = '') => typeof value === 'string' && value.length <= 200 && pattern.test(value) ? value : otherwise
export const colourShape = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([a-z\d\s.,%/+-]*\)|transparent)$/i
const colour = (value: unknown) => matching(value, colourShape, 'transparent')
const length = (value: unknown) => matching(value, /^(-?[\d.]+(e-?\d+)?(px|%|em)?|auto|none|normal)$/)
const word = (value: unknown) => matching(value, /^[a-z -]{0,40}$/)
const box = (value: unknown): Box => {
  const { x, y, w, h } = record(value)
  return { x: number(x), y: number(y), w: number(w, 0), h: number(h, 0) }
}
export const ref = (value: unknown): Ref | null => {
  const { selector, said } = record(value)
  return typeof selector === 'string' && selector && selector.length <= 600 ? { selector, said: text(said, 80) } : null
}

const lengths = /^(font-size|line-height|letter-spacing|row-gap|column-gap|(max-|min-)?(width|height)|(padding|margin)-\w+|border-top-(left-radius|width))$/
function computed(value: unknown) {
  const style: Record<string, string> = {}
  for (const [name, raw] of Object.entries(record(value)).slice(0, 60)) {
    style[name] = /color$/.test(name) ? colour(raw)
      : name === 'background-image' ? (raw === 'none' ? 'none' : 'image')
        : name === 'box-shadow' ? matching(raw, /^(none|rgba?\([\d\s.,]+\)( -?[\d.]+px){2,4})$/, 'custom')
        : name === 'translate' ? matching(raw, /^(none|-?[\d.]+(px|%)?( -?[\d.]+(px|%)?){0,2})$/, 'none')
          // A corner can have two radii, and a size can be a calculation. The first number stands for it.
          : lengths.test(name) ? length(text(raw, 40).split(' ')[0])
            : name === 'opacity' || name === 'font-weight' ? matching(raw, /^[\d.]+$/) : word(raw)
  }
  return style
}

// Ids and classes are compared with the source, so they are kept as they are.
const exact = (value: unknown, most: number) => typeof value === 'string' ? value.slice(0, most) : ''
const step = (value: unknown): Step => {
  const [tag, index, count, id, classes] = list(value, 5)
  return [exact(tag, 40), number(index, 0, 1e6), number(count, 1, 1e6), exact(id, 200), exact(classes, 2000)]
}

const places = (value: unknown, size: number) => list(value, 60).filter(place => Number.isInteger(place) && (place as number) >= 0 && (place as number) < size) as number[]
function seat(value: unknown): Seat | null {
  const item = record(value), parent = ref(item.parent)
  const kids = list(item.kids, 60).map(kid => exact(kid, 100)), order = places(item.order, kids.length)
  const visible = places(item.visible, kids.length), boxes = list(item.boxes, 60).map(box)
  if (!parent || kids.length < 2 || order.length !== kids.length || new Set(order).size !== order.length || visible.length !== boxes.length) return null
  return {
    parent, tag: matching(item.tag, /^[a-z][a-z\d-]{0,30}$/i, 'div').toLowerCase(), classes: exact(item.classes, 2000), trail: list(item.trail, 64).map(step),
    component: matching(item.component, /^[\w <$.]{0,120}$/), display: word(item.display), direction: word(item.direction),
    kids, order, at: Math.round(number(item.at, 0, kids.length - 1)), visible, boxes,
  }
}

function detail(value: unknown): Detail | null {
  if (!value) return null
  const item = record(value), parent = record(item.parent)
  return {
    tag: matching(item.tag, /^[a-z][a-z\d-]{0,30}$/i, 'div').toLowerCase(), words: text(item.words, 60), box: box(item.box),
    trail: list(item.trail, 64).map(step), link: exact(item.link, 300), component: matching(item.component, /^[\w <$.]{0,120}$/),
    seat: seat(item.seat), inner: list(item.inner, 40).map(box), picture: item.picture === true,
    svg: item.svg === true, text: item.text === true, plain: item.plain === true,
    kids: number(item.kids, 0, 10000), alike: Math.round(number(item.alike, 1, 200)),
    parent: { display: word(parent.display), direction: word(parent.direction) }, style: computed(item.style),
  }
}

function writing(value: unknown): Writing | null {
  if (!value) return null
  const item = record(value)
  return {
    ...box(item), family: matching(item.family, /^[\p{L}\p{N} ,'"._-]*$/u), size: length(item.size), weight: matching(item.weight, /^\d{1,4}$/),
    slant: word(item.slant), line: length(item.line), spacing: length(item.spacing), align: word(item.align), transform: word(item.transform),
    color: colour(item.color), back: colour(item.back), value: text(item.value, 5000),
  }
}

export function readReport(data: unknown): Report | undefined {
  const item = record(data)
  if (item.type === 'state') return {
    type: 'state', seq: number(item.seq), hover: item.hover ? box(item.hover) : null,
    picked: list(item.picked, 20).map(detail), group: list(item.group, 40).map(box), writing: writing(item.writing),
  }
  if (item.type === 'ref') return {
    type: 'ref', id: number(item.id), ref: ref(item.ref), deeper: item.deeper === true,
    index: Number.isInteger(item.index) ? number(item.index, 0, 1000) : undefined,
  }
  if (item.type === 'where') return { type: 'where', id: number(item.id), x: number(item.x, 0), y: number(item.y, 0) }
  if (item.type === 'missing') return { type: 'missing', selectors: list(item.selectors, 300).map(value => exact(value, 600)) }
  if (item.type === 'tokens') {
    const numbers = (value: unknown) => list(value, 8).map(n => Math.round(number(n, 0, 999)))
    return { type: 'tokens', sizes: numbers(item.sizes), spaces: numbers(item.spaces), radii: numbers(item.radii),
      colors: list(item.colors, 30).map(colour).filter(value => value !== 'transparent') }
  }
}
