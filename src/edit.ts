/** What a person may try on a page. Only these properties, and only values in these shapes, ever reach a stylesheet. */
const colour = /^(#[0-9a-f]{6}([0-9a-f]{2})?|transparent)$/i
const size = /^\d{1,5}(\.\d{1,3})?px$/
const signed = /^-?\d{1,5}(\.\d{1,3})?px$/
const sides = ['top', 'right', 'bottom', 'left']
const place = /^(flex-start|center|flex-end|start|end)$/

const shapes: Record<string, RegExp> = {
  'font-size': size, 'font-weight': /^[1-9]00$/, 'line-height': /^\d{1,2}(\.\d{1,3})?$/,
  'letter-spacing': /^-?\d(\.\d{1,3})?em$/, 'text-align': /^(left|center|right)$/, color: colour,
  width: /^(\d{1,5}(\.\d{1,3})?(px|%)|auto)$/, height: /^(\d{1,5}(\.\d{1,3})?(px|%)|auto)$/,
  'max-width': /^none$/, 'max-height': /^none$/, 'min-width': /^0px$/, 'min-height': /^0px$/,
  'flex-grow': /^0$/, 'flex-shrink': /^0$/, 'flex-basis': /^auto$/, display: /^inline-block$/,
  ...Object.fromEntries(sides.flatMap(side => [['padding-' + side, size], ['margin-' + side, signed]])),
  'row-gap': size, 'column-gap': size, 'flex-direction': /^(row|column)$/,
  'justify-content': place, 'justify-items': place, 'align-items': place,
  'border-radius': /^\d{1,5}(\.\d{1,3})?(px|%)$/, 'background-color': colour, 'background-image': /^none$/,
  'border-width': size, 'border-style': /^(solid|none)$/, 'border-color': colour,
  opacity: /^(0(\.\d{1,3})?|1)$/, translate: /^(none|-?\d{1,5}px -?\d{1,5}px)$/,
}

export const allowedStyle = (property: string, value: string) => Object.hasOwn(shapes, property) && value.length <= 32 && shapes[property]!.test(value)

/** One property of one element, as people share it and as an assistant receives it. Short names keep it under the limit on a value. */
export type EditValue = {
  /** Selector, words, what a person calls it, tag and classes. All but `n` come from the page. */
  s: string; t: string; n: string; g: string; c: string
  /** The path down the source: tag, place, count, and hashes of id and classes. `l` hashes its address. */
  tr: [string, number, number, string, string][]; l: string
  /** A style property, or `text` with `i` naming the run of words. */
  p: string; i?: number
  /** Before and after. For words, `b` hashes the old ones and `bs` quotes their start. */
  b: string; bs?: string; a: string
  /** Every element built the same way takes it, and how many there were. */
  all?: boolean; k: number
  /** How wide the page was, the React components around it and the page of a package it is on. */
  w: number; m?: string; pg?: string
}
export const editProperty = (value: Pick<EditValue, 'p' | 'i'>) => value.p === 'text' ? 'text-' + value.i : value.p
export const editLimits = { words: 600 }

const short = (value: unknown, most: number) => typeof value === 'string' && value.length <= most
const count = (value: unknown, most: number) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most
const fields = new Set(['s', 't', 'n', 'g', 'c', 'tr', 'l', 'p', 'i', 'b', 'bs', 'a', 'all', 'k', 'w', 'm', 'pg'])

/** Undefined when a shared change has the right shape. A value that could break out of a stylesheet never passes. */
export function editProblem(target: string, value: unknown): string | undefined {
  const wrong = '试改的内容格式不对。'
  if (!value || typeof value !== 'object' || Object.keys(value).some(key => !fields.has(key))) return wrong
  const { s, t, n, g, c, tr, l, p, i, b, bs, a, all, k, w, m, pg } = value as EditValue
  if (!short(s, 600) || !s || !short(t, 80) || !short(n, 12) || !short(g, 40) || !short(c, 200) || !short(l, 16) || !count(k, 1000) || !count(w, 100000)) return wrong
  if (!Array.isArray(tr) || tr.length > 64 || tr.some(step => !Array.isArray(step) || step.length !== 5 || !short(step[0], 40) || !count(step[1], 1e6) || !count(step[2], 1e6) || !short(step[3], 16) || !short(step[4], 16))) return wrong
  if (all !== undefined && typeof all !== 'boolean' || m !== undefined && !short(m, 120) || pg !== undefined && !short(pg, 200)) return wrong
  const words = p === 'text'
  if (words ? !count(i, 1000) || !short(b, 16) || !short(bs, 100) || !short(a, editLimits.words) : i !== undefined || bs !== undefined || !short(b, 80) || !short(a, 32) || !allowedStyle(p, a)) return wrong
  if (target.split('/')[1] !== editProperty({ p, i })) return 'target 请写成 元素/属性。'
}
