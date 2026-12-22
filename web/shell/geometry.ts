export type Point = { x: number; y: number }
type Size = { width: number; height: number }

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export function dockPosition(point: Point, viewport: Size, dock: Size): Point {
  return {
    x: clamp(point.x, 10, viewport.width - dock.width - 10),
    y: clamp(point.y, 10, viewport.height - dock.height - 10),
  }
}

export function panelPosition(dock: Size & Point, viewport: Size) {
  const width = Math.min(420, viewport.width - 16)
  const right = dock.x + dock.width / 2 > viewport.width / 2
  const left = clamp(right ? dock.x + dock.width - width : dock.x, 8, viewport.width - width - 8)
  const above = dock.y - 10
  const below = viewport.height - dock.y - dock.height - 10
  const useAbove = above >= below
  const offset = Math.max(above, below) < Math.min(485, viewport.height * .72) ? 8
    : viewport.height - Math.max(above, below)
  return {
    width, left, maxHeight: Math.min(710, viewport.height - offset - 8),
    ...(useAbove ? { bottom: offset } : { top: offset }),
  }
}

export function anchorPoint(anchor?: string): Point | undefined {
  const match = /^view:(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(anchor ?? '')
  if (!match) return
  const x = Number(match[1])
  const y = Number(match[2])
  return x <= 100 && y <= 100 ? { x, y } : undefined
}

const gap = 10
/** The active card lines up with its text. Its neighbours give way instead of covering it. */
export function stack(items: { id: string; wanted: number; height: number }[], active?: string) {
  const sorted = [...items].sort((a, b) => a.wanted - b.wanted)
  const tops = new Map<string, number>()
  const pivot = Math.max(0, sorted.findIndex(item => item.id === active))
  let edge = 0
  for (let i = pivot; i < sorted.length; i++) {
    const top = i === pivot ? Math.max(0, sorted[i].wanted) : Math.max(edge, sorted[i].wanted)
    tops.set(sorted[i].id, top)
    edge = top + sorted[i].height + gap
  }
  edge = tops.get(sorted[pivot]?.id) ?? 0
  for (let i = pivot - 1; i >= 0; i--) {
    const top = Math.min(sorted[i].wanted, edge - gap - sorted[i].height)
    tops.set(sorted[i].id, top)
    edge = top
  }
  // Cards never leave the top of the page. Push everything down when the pivot sits too high.
  let floor = 0
  for (const item of sorted) {
    const top = Math.max(floor, tops.get(item.id)!)
    tops.set(item.id, top)
    floor = top + item.height + gap
  }
  return tops
}
