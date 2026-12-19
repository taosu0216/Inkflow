import { memo } from 'react'
import type { BoardShape } from './model'
import type { Bounds, Point } from './geometry'
import { anchorAt, bounds, rect } from './geometry'

export const palette = [
  ['墨黑', '#293c36', '#e0e7e4'],
  ['松绿', '#1d876b', '#c4f1d9'],
  ['金黄', '#ca871c', '#fff0a4'],
  ['珊瑚红', '#d25d54', '#ffd6c5'],
  ['蓝色', '#387cce', '#c8e2ff'],
  ['紫色', '#8664ca', '#e6d8ff'],
]

type Draw = { type: BoardShape['type']; start: Point; color: string; points: Point[] }
const round = (n: number) => Math.round(n * 10) / 10

export function drawing({ type, start, color, points }: Draw, end: Point, shapes: BoardShape[], zoom: number): BoardShape {
  const base = { id: 'preview', type, color }
  const box = rect(start, end)
  const click = Math.max(box.w, box.h) * zoom < 5
  if (type === 'arrow') {
    const from = anchorAt(shapes, start)
    const to = anchorAt(shapes, end)
    return { ...base, ...start, w: click ? 150 : end.x - start.x, h: click ? 0 : end.y - start.y,
      from, to: from === to ? undefined : to }
  }
  if (type === 'pen') {
    const range = bounds(points.map(p => ({ ...p, w: 0, h: 0 })))
    return { ...base, ...range, points: points.map(p => [round(p.x - range.x), round(p.y - range.y)]) }
  }
  const [w, h] = type === 'note' ? [192, 162] : type === 'text' ? [220, 48] : [176, 110]
  if (click) return { ...base, x: start.x - w / 2, y: start.y - h / 2, w, h }
  return { ...base, ...box, w: Math.max(48, box.w), h: Math.max(44, box.h) }
}

function strokePath(points: [number, number][]) {
  if (!points.length) return ''
  let d = 'M' + points[0]
  if (points.length === 1) return d + 'l.1 0'
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i], next = points[i + 1]
    d += ' Q' + x + ' ' + y + ' ' + round((x + next[0]) / 2) + ' ' + round((y + next[1]) / 2)
  }
  return d + ' L' + points.at(-1)
}

function ShapeBody({ shape, editing }: { shape: BoardShape; editing: boolean }) {
  const { type, color, w, h, text } = shape
  if (type === 'pen' || type === 'arrow') {
    const d = type === 'pen' ? strokePath(shape.points ?? []) : 'M0 0 L' + w + ' ' + h
    return <g fill="none" strokeLinecap="round" strokeLinejoin="round" stroke={color}>
      <path stroke="transparent" strokeWidth={16} d={d} />
      <path strokeWidth={type === 'pen' ? 3.5 : 2.5} d={d} />
      {type === 'arrow' && <path strokeWidth={2.5} d="M-12 -6 L0 0 L-12 6"
        transform={'translate(' + w + ' ' + h + ') rotate(' + Math.atan2(h, w) * 180 / Math.PI + ')'} />}
    </g>
  }
  const paper = palette.find(swatch => swatch[1] === color)?.[2] ?? color
  return <>
    {type === 'note' && <rect className="ink-note" width={w} height={h} rx={4} fill={paper} />}
    {type === 'rect' && <rect width={w} height={h} rx={10} fill={color} fillOpacity={0.08} stroke={color} strokeWidth={2.5} />}
    {type === 'ellipse' && <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill={color} fillOpacity={0.08} stroke={color} strokeWidth={2.5} />}
    {type === 'text' && <rect width={w} height={h} fill="transparent" />}
    {text && !editing && <foreignObject width={w} height={h} pointerEvents="none">
      <div className={'ink-label ink-label-' + type} style={{ color: type === 'note' ? '#27332d' : color }}>{text}</div>
    </foreignObject>}
  </>
}

export const Shape = memo(function Shape({ shape, editing }: { shape: BoardShape; editing: boolean }) {
  return <g data-shape={shape.id} data-kind={shape.type} transform={'translate(' + shape.x + ' ' + shape.y + ')'}>
    <ShapeBody shape={shape} editing={editing} />
  </g>
})

export function Selection({ box, size, resize }: { box: Bounds; size: number; resize: boolean }) {
  return <>
    <rect x={box.x - 4 * size} y={box.y - 4 * size} width={box.w + 8 * size} height={box.h + 8 * size}
      rx={3 * size} fill="none" stroke="#168569" strokeWidth={1.6 * size} pointerEvents="none" />
    {resize && <g data-resize="" style={{ cursor: 'nwse-resize' }} transform={'translate(' + (box.x + box.w + 4 * size) + ' ' + (box.y + box.h + 4 * size) + ') scale(' + size + ')'}>
      <rect x={-13} y={-13} width={26} height={26} fill="transparent" />
      <rect x={-5} y={-5} rx={2} width={10} height={10} stroke="#168569" fill="#fff" strokeWidth={1.8} />
    </g>}
  </>
}
