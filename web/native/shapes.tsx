import { lazy, memo, Suspense } from 'react'
import type { BoardShape } from './model'
import { boardFields, boardSize } from '../../src/native'
import { anchorAt, bounds, center, curve, isBox, rect, type Bounds, type Handle, type Point } from './geometry'
import { inkPath, linePath, outline } from './board/sketch'
import { Picture } from './board/picture'

const BoardIcon = lazy(() => import('./board/icons').then(m => ({ default: m.BoardIcon })))

/** Name, line colour and the paper tone used for notes and solid fills. */
export const palette = [
  ['墨黑', '#1d1c1a', '#e7e8ea'], ['灰色', '#868a92', '#eeeff1'], ['紫色', '#8664ca', '#e6d8ff'], ['蓝色', '#387cce', '#c8e2ff'],
  ['天蓝', '#2f9bb8', '#c9edf5'], ['松绿', '#1d876b', '#c4f1d9'], ['草绿', '#6f972c', '#e2f0bd'], ['金黄', '#ca871c', '#fff0a4'],
  ['橙色', '#da7027', '#ffdfc0'], ['珊瑚红', '#d25d54', '#ffd6c5'], ['粉色', '#cd5a91', '#ffd8e8'], ['棕色', '#8c6448', '#ecdccd'],
]
// Boards saved before the palette changed keep their own black.
const legacyInk = '#293c36'
export const sameColor = (a: string, b: string) => a === b || (a === legacyInk && b === palette[0][1])
const paperOf = (color: string) => color === legacyInk ? '#e0e7e4' : palette.find(swatch => swatch[1] === color)?.[2]

const lineWidth = { s: 2, m: 3, l: 5, xl: 9 }
const labelSize = { s: 14, m: 18, l: 26, xl: 38 }
const fonts = {
  sans: undefined,
  hand: '"Bradley Hand", "Segoe Print", "Kaiti SC", STKaiti, KaiTi, cursive',
  serif: '"Iowan Old Style", Georgia, "Songti SC", "Noto Serif CJK SC", SimSun, serif',
  mono: 'var(--mono)',
}

export function labelStyle(shape: BoardShape) {
  const { type, size, font, align, color } = shape
  return {
    // Light colours need some ink before they can be read as text.
    color: type === 'note' ? '#27251f' : `color-mix(in srgb, ${color} 80%, #1d1c1a)`,
    fontSize: size ? labelSize[size] * (type === 'text' ? 1.25 : isBox(shape) ? 1 : .85) : undefined,
    fontFamily: font && fonts[font],
    textAlign: align,
  }
}

export type Styles = Partial<Pick<BoardShape, 'fill' | 'stroke' | 'size' | 'font' | 'align' | 'heads' | 'opacity' | 'icon'>>
type Draw = { type: BoardShape['type']; start: Point; color: string; points: Point[]; styles?: Styles; even?: boolean }
const round = (n: number) => Math.round(n * 10) / 10

function applicable(type: BoardShape['type'], styles: Styles = {}) {
  const allowed = boardFields(type)
  return Object.fromEntries(Object.entries(styles).filter(([key, value]) =>
    value !== undefined && allowed.includes(key as keyof BoardShape))) as Styles
}

export function drawing({ type, start, color, points, styles, even }: Draw, end: Point, shapes: BoardShape[], zoom: number): BoardShape {
  const base = { id: 'preview', type, color, ...applicable(type, styles) }
  if (type === 'arrow' || type === 'line') {
    const from = anchorAt(shapes, start)
    const to = anchorAt(shapes, end)
    let w = end.x - start.x, h = end.y - start.y
    const click = Math.max(Math.abs(w), Math.abs(h)) * zoom < 5
    if (even && !to) {
      const angle = Math.round(Math.atan2(h, w) / (Math.PI / 12)) * Math.PI / 12, length = Math.hypot(w, h)
      w = Math.cos(angle) * length
      h = Math.sin(angle) * length
    }
    return { ...base, ...start, w: click ? 150 : w, h: click ? 0 : h, from, to: from === to ? undefined : to }
  }
  if (type === 'pen') {
    const range = bounds(points.map(p => ({ ...p, w: 0, h: 0 })))
    return { ...base, ...range, points: points.map(p => [round(p.x - range.x), round(p.y - range.y)]) }
  }
  let box = rect(start, end)
  const click = Math.max(box.w, box.h) * zoom < 5
  const [w, h] = boardSize(type)
  if (click) return { ...base, x: start.x - w / 2, y: start.y - h / 2, w, h }
  if (even || type === 'icon') {
    const side = Math.max(box.w, box.h)
    box = { x: end.x < start.x ? start.x - side : start.x, y: end.y < start.y ? start.y - side : start.y, w: side, h: side }
  }
  return { ...base, ...box, w: Math.max(48, box.w), h: Math.max(44, box.h) }
}

const dashes = (stroke: BoardShape['stroke'], width: number) => stroke === 'dashed' ? width * 3.4 + ' ' + width * 2.6
  : stroke === 'dotted' ? '0.1 ' + width * 2.4 : undefined

function Connector({ shape, editing }: { shape: BoardShape; editing: boolean }) {
  const { type, w, h, color, size, stroke, text } = shape
  const width = size ? lineWidth[size] : 2.5
  const local = curve({ x: 0, y: 0, w, h, bend: shape.bend })
  const { x: cx, y: cy } = local.control
  const d = shape.bend ? 'M0 0 Q' + round(cx) + ' ' + round(cy) + ' ' + w + ' ' + h : 'M0 0 L' + w + ' ' + h
  const heads = type === 'line' ? 'none' : shape.heads ?? 'end'
  const reach = 9 + width * 1.6
  const head = 'M' + -reach + ' ' + -reach * .52 + ' L0 0 L' + -reach + ' ' + reach * .52
  const turn = (dx: number, dy: number) => Math.atan2(dy, dx) * 180 / Math.PI
  return <>
    <g fill="none" strokeLinecap="round" strokeLinejoin="round" stroke={color}>
      <path stroke="transparent" strokeWidth={Math.max(16, width + 8)} d={d} />
      <path strokeWidth={width} strokeDasharray={dashes(stroke, width)} d={d} />
      {heads !== 'none' && <path strokeWidth={width} d={head}
        transform={'translate(' + w + ' ' + h + ') rotate(' + turn(w - cx, h - cy) + ')'} />}
      {heads === 'both' && <path strokeWidth={width} d={head} transform={'rotate(' + turn(-cx, -cy) + ')'} />}
    </g>
    {text && !editing && <foreignObject x={local.middle.x - 110} y={local.middle.y - 60} width={220} height={120} pointerEvents="none">
      <div className="ink-line-label"><span style={labelStyle(shape)}>{text}</span></div>
    </foreignObject>}
  </>
}

function Pen({ shape: { points = [], color, size, stroke } }: { shape: BoardShape }) {
  const width = size ? lineWidth[size] * 1.5 : 3.5
  const d = linePath(points)
  return <g fill="none" strokeLinecap="round" strokeLinejoin="round" stroke={color}>
    <path stroke="transparent" strokeWidth={Math.max(16, width + 8)} d={d} />
    {stroke === 'draw' ? <path d={inkPath(points, width)} fill={color} stroke="none" />
      : <path strokeWidth={width} strokeDasharray={dashes(stroke, width)} d={d} />}
  </g>
}

function ShapeBody({ shape, editing }: { shape: BoardShape; editing: boolean }) {
  const { type, color, w, h, text, size, stroke } = shape
  if (type === 'pen') return <Pen shape={shape} />
  if (!isBox(shape)) return <Connector shape={shape} editing={editing} />
  const paper = paperOf(color) ?? color
  if (type === 'frame') return <>
    <rect className="ink-frame" width={w} height={h} rx={8} pointerEvents="none" />
    <rect width={w} height={h} rx={8} fill="none" stroke="transparent" strokeWidth={14} pointerEvents="stroke" />
    <foreignObject y={-30} width={w} height={26}>
      <div className="ink-frame-title">{!editing && (text || '画框')}</div>
    </foreignObject>
  </>
  if (type === 'image') return <Picture shape={shape} />
  if (type === 'icon') return <>
    <rect width={w} height={h} fill="transparent" />
    <Suspense fallback={null}><BoardIcon name={shape.icon!} color={color} width={w} height={h}
      strokeWidth={{ s: 1.4, m: 1.8, l: 2.2, xl: 2.7 }[size ?? 'm']} /></Suspense>
  </>
  const width = size ? lineWidth[size] : 2.5
  const fill = shape.fill ?? 'semi'
  return <>
    {type === 'note' && <rect className="ink-sticky" width={w} height={h} rx={4} fill={paper} />}
    {type === 'text' && <rect width={w} height={h} fill="transparent" />}
    {type !== 'note' && type !== 'text' && <path d={outline(shape)} strokeLinejoin="round" strokeLinecap="round"
      fill={fill === 'none' ? 'transparent' : fill === 'solid' ? paperOf(color) ?? `color-mix(in srgb, ${color} 26%, #ffffff)` : color} fillOpacity={fill === 'semi' ? 0.08 : undefined}
      stroke={color} strokeWidth={width} strokeDasharray={dashes(stroke, width)} />}
    {text && !editing && <foreignObject width={w} height={h} pointerEvents="none">
      <div className={'ink-label ink-label-' + type} style={labelStyle(shape)}>{text}</div>
    </foreignObject>}
  </>
}

function transform({ x, y, w, h, rotation }: BoardShape) {
  return 'translate(' + x + ' ' + y + ')' + (rotation ? ' rotate(' + rotation + ' ' + w / 2 + ' ' + h / 2 + ')' : '')
}

// Every change reads the whole board again. Compare values so only the edited shape repaints.
function unchanged(a: { shape: BoardShape; editing: boolean }, b: { shape: BoardShape; editing: boolean }) {
  if (a.editing !== b.editing) return false
  if (a.shape === b.shape) return true
  const before: Record<string, unknown> = a.shape, after: Record<string, unknown> = b.shape
  const keys = Object.keys(after)
  return keys.length === Object.keys(before).length && keys.every(key => before[key] === after[key])
}

export const Shape = memo(function Shape({ shape, editing }: { shape: BoardShape; editing: boolean }) {
  return <g data-shape={shape.id} data-kind={shape.type} opacity={shape.opacity} transform={transform(shape)}>
    <ShapeBody shape={shape} editing={editing} />
  </g>
}, unchanged)

const handles: [Handle, number, number, string][] = [
  ['n', .5, 0, 'ns'], ['e', 1, .5, 'ew'], ['s', .5, 1, 'ns'], ['w', 0, .5, 'ew'],
  ['nw', 0, 0, 'nwse'], ['ne', 1, 0, 'nesw'], ['sw', 0, 1, 'nesw'], ['se', 1, 1, 'nwse'],
]

/** One frame around the selection. A single shape keeps the frame in its own turned axes. */
export function Selection({ shapes, size, resize, turn, compact }: {
  shapes: BoardShape[]; size: number; resize: boolean; turn: boolean; compact?: boolean
}) {
  const single = shapes.length === 1 ? shapes[0] : undefined
  if (single && !isBox(single) && single.type !== 'pen') return <Ends shape={single} size={size} />
  const box: Bounds = single ?? bounds(shapes)
  const middle = center(box)
  const gap = 4 * size, x = box.x - gap, y = box.y - gap, w = box.w + gap * 2, h = box.h + gap * 2
  const tight = Math.min(w, h) / size < 44
  return <g transform={single?.rotation ? 'rotate(' + single.rotation + ' ' + middle.x + ' ' + middle.y + ')' : undefined}>
    {!single && shapes.map(s => <Outline key={s.id} shape={s} size={size} />)}
    <rect x={x} y={y} width={w} height={h} rx={3 * size} fill="none" stroke="var(--select-line)" strokeWidth={1.6 * size} pointerEvents="none" />
    {turn && <g data-handle="turn" className="ink-turn" transform={'translate(' + (x + w / 2) + ' ' + (y - (compact ? 28 : 22) * size) + ') scale(' + size + ')'}>
      <path d="M0 22V7" stroke="var(--select-line)" strokeWidth={1.4} />
      <circle r={13} fill="transparent" /><circle r={5} className="ink-knob" />
    </g>}
    {resize && handles.map(([name, fx, fy, cursor]) => {
      const corner = name.length === 2
      // A group and a picture keep their proportions, so only their corners pull.
      if ((compact && name !== 'se') || (tight && name !== 'se' && name !== 'nw') || ((!single || single.type === 'image') && !corner)) return null
      return <g key={name} data-handle={name} {...(name === 'se' ? { 'data-resize': '' } : {})} style={{ cursor: cursor + '-resize' }}
        transform={'translate(' + (x + w * fx) + ' ' + (y + h * fy) + ') scale(' + size + ')'}>
        {corner ? <><rect x={-13} y={-13} width={26} height={26} fill="transparent" /><rect x={-5} y={-5} rx={2} width={10} height={10} className="ink-knob" /></>
          : <rect x={fx === .5 ? -w / size / 2 + 13 : -5} y={fy === .5 ? -h / size / 2 + 13 : -5} fill="transparent"
            width={fx === .5 ? Math.max(0, w / size - 26) : 10} height={fy === .5 ? Math.max(0, h / size - 26) : 10} />}
      </g>
    })}
  </g>
}

function Ends({ shape, size }: { shape: BoardShape; size: number }) {
  const points = [
    ['from', shape.x, shape.y], ['to', shape.x + shape.w, shape.y + shape.h],
    ['bend', curve(shape).middle.x, curve(shape).middle.y],
  ] as const
  return <>{points.map(([name, x, y]) => <g key={name} data-handle={name} className="ink-end"
    transform={'translate(' + x + ' ' + y + ') scale(' + size + ')'}>
    <circle r={13} fill="transparent" /><circle r={name === 'bend' ? 4 : 5.5} className="ink-knob" />
  </g>)}</>
}

export function Outline({ shape, size, color = 'var(--select-line)' }: { shape: BoardShape; size: number; color?: string }) {
  if (!isBox(shape) && shape.type !== 'pen') {
    const { control } = curve(shape)
    return <path fill="none" pointerEvents="none" stroke={color} strokeWidth={1.4 * size}
      d={'M' + shape.x + ' ' + shape.y + ' Q' + control.x + ' ' + control.y + ' ' + (shape.x + shape.w) + ' ' + (shape.y + shape.h)} />
  }
  const middle = center(shape)
  return <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={2 * size} fill="none" pointerEvents="none"
    stroke={color} strokeWidth={1.4 * size} transform={shape.rotation ? 'rotate(' + shape.rotation + ' ' + middle.x + ' ' + middle.y + ')' : undefined} />
}
