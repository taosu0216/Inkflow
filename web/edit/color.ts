export type Rgba = { r: number; g: number; b: number; a: number }
export type Hsv = { h: number; s: number; v: number }

const canvas = document.createElement('canvas')
canvas.width = canvas.height = 1
const brush = canvas.getContext('2d', { willReadFrequently: true })!

/** Any color the browser understands, as numbers. Painting it is the one way that covers every notation. */
export function rgba(value: string): Rgba {
  brush.clearRect(0, 0, 1, 1)
  brush.fillStyle = 'transparent'
  brush.fillStyle = value
  brush.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = brush.getImageData(0, 0, 1, 1).data
  return { r: r!, g: g!, b: b!, a: Math.round(a! / 255 * 100) / 100 }
}

const two = (n: number) => Math.round(n).toString(16).padStart(2, '0')
export const written = ({ r, g, b, a }: Rgba) => a === 0 ? 'transparent' : '#' + two(r) + two(g) + two(b) + (a < 1 ? two(a * 255) : '')
export const hex = (value: string) => written(rgba(value))

// The two conversions follow Anti Web Slop's editor (MIT, see THIRD_PARTY.md).
export function toHsv({ r, g, b }: Rgba): Hsv {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const v = Math.max(R, G, B), d = v - Math.min(R, G, B)
  const t = !d ? 0 : v === R ? ((G - B) / d) % 6 : v === G ? (B - R) / d + 2 : (R - G) / d + 4
  return { h: (t * 60 + 360) % 360, s: v ? d / v : 0, v }
}
export function fromHsv({ h, s, v }: Hsv, a: number): Rgba {
  const part = (n: number) => {
    const k = (n + h / 60) % 6
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))
  }
  return { r: part(5), g: part(3), b: part(1), a }
}
