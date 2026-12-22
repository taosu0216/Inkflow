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
