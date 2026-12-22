import { useEffect, useRef, useState } from 'react'
import type { Awareness } from 'y-protocols/awareness'
import type { BoardShape } from '../model'
import { agentLogo } from '../logos'
import { identity } from '../toolbar'
import { toScreen, type Point, type View } from '../geometry'
import { Outline } from '../shapes'
import { inkPath } from './sketch'

export type Camera = Point & { zoom: number; w: number; h: number }
export type Mate = {
  id: number; name: string; color: string; pointer?: Point; selection: string[]; camera?: Camera; laser: boolean; chat: string; following?: number; agent?: boolean
}

const point = (value: unknown): value is Point => {
  const p = value as Point | null
  return Number.isFinite(p?.x) && Number.isFinite(p?.y)
}
const round = (n: number) => Math.round(n * 10) / 10

/** Another browser wrote these states. Read only the fields and sizes this board can draw. */
export function readMates(awareness: Awareness): Mate[] {
  const mates: Mate[] = []
  awareness.getStates().forEach((state, id) => {
    const { user, pointer, selection, camera, laser, chat, following } = state
    if (id === awareness.clientID || !user || typeof user.name !== 'string') return
    mates.push({
      id, name: user.name.slice(0, 20),
      color: /^#[a-f0-9]{6}$/i.test(user.color) ? user.color : identity(id).color,
      pointer: point(pointer) ? pointer : undefined,
      selection: Array.isArray(selection) ? selection.filter(item => typeof item === 'string').slice(0, 40) : [],
      camera: point(camera) && ['zoom', 'w', 'h'].every(key => (camera as Record<string, unknown>)[key] as number > 0) ? camera as Camera : undefined,
      laser: laser === true, chat: typeof chat === 'string' ? chat.slice(0, 60) : '',
      following: typeof following === 'number' ? following : undefined, agent: user.agent === true,
    })
  })
  return mates
}

function useMates(awareness?: Awareness) {
  const [mates, set] = useState<Mate[]>([])
  useEffect(() => {
    if (!awareness) return
    const refresh = () => set(readMates(awareness))
    refresh()
    awareness.on('change', refresh)
    return () => awareness.off('change', refresh)
  }, [awareness])
  return mates
}

/** The server accepts 1200 bytes for a whole state. Selections of long names are cut, never rejected. */
export function shareSelection(awareness: Awareness, ids: string[]) {
  const shared: string[] = []
  let bytes = 0
  for (const id of ids) {
    bytes += new TextEncoder().encode(JSON.stringify(id)).length + 1
    if (bytes > 440) break
    shared.push(id)
  }
  awareness.setLocalStateField('selection', shared)
}

export function cameraOf(view: View, w: number, h: number): Camera {
  return { x: round((w / 2 - view.x) / view.zoom), y: round((h / 2 - view.y) / view.zoom),
    zoom: Math.round(view.zoom * 1000) / 1000, w, h }
}

export function followView({ x, y, zoom, w, h }: Camera, width: number, height: number): View {
  const scale = zoom * Math.min(width / w, height / h)
  return { x: width / 2 - x * scale, y: height / 2 - y * scale, zoom: scale }
}

/** The person whose own view decides what a follower sees. A circle has none, or its views would shrink each other. */
export function leading(mates: Mate[], id: number, me: number) {
  const passed = new Set([me])
  let mate = mates.find(m => m.id === id)
  while (mate?.following !== undefined) {
    passed.add(mate.id)
    const next = mate.following
    if (passed.has(next)) return
    mate = mates.find(m => m.id === next)
  }
  return mate
}

export function MateSelections({ awareness, shapes, size }: { awareness?: Awareness; shapes: BoardShape[]; size: number }) {
  const mates = useMates(awareness)
  return <>{mates.map(mate => mate.selection.map(id => {
    const shape = shapes.find(s => s.id === id)
    return shape && <g key={mate.id + id} data-selected-by={mate.name}><Outline shape={shape} size={size * 1.3} color={mate.color} /></g>
  }))}</>
}

const inset = 26
export function Pointers({ awareness, view, width, height, follow }: {
  awareness?: Awareness; view: View; width: number; height: number; follow: (id: number) => void
}) {
  const mates = useMates(awareness)
  // Panning moves the layer at once. Only a peer's own movement is eased.
  return <><div className="ink-pointers" style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px)' }}>
    {mates.map(({ pointer, name, color, id, chat, agent }) => pointer &&
      <div key={id} className={'ink-pointer' + (agent ? ' is-agent' : '')} aria-label={name + ' 的光标'}
        style={{ color, transform: 'translate(' + pointer.x * view.zoom + 'px,' + pointer.y * view.zoom + 'px)' }}>
        <svg width="20" height="21" viewBox="0 0 20 21"><path d="M2.5 2.2 16.4 9.3c.9.5.8 1.8-.2 2.1l-5.3 1.5-2.6 4.9c-.5.9-1.9.7-2.1-.3Z" fill="currentColor" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" /></svg>
        <button type="button" title={'跟着 ' + name + ' 看'} style={{ backgroundColor: color }} onClick={() => follow(id)}
          onPointerDown={e => e.stopPropagation()}>{agent && agentLogo(name) && <img className="ink-logo" src={agentLogo(name)} alt="" />}{name}{chat && <b>{chat}</b>}</button>
      </div>)}
  </div>
    {mates.map(({ pointer, camera, name, color, id, agent }) => {
      const target = pointer ?? camera
      if (!target || !width) return null
      const p = toScreen(target, view)
      if (p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height) return null
      const x = Math.max(inset, Math.min(width - inset, p.x)), y = Math.max(inset + 44, Math.min(height - inset - 60, p.y))
      return <button key={id} type="button" className={'ink-away' + (agent ? ' is-agent' : '')} title={'跟着 ' + name + ' 看'} aria-label={'跟着画面外的 ' + name + ' 看'}
        onPointerDown={e => e.stopPropagation()} onClick={() => follow(id)} style={{ left: x, top: y, backgroundColor: color }}>
        <i style={{ transform: 'rotate(' + Math.atan2(p.y - y, p.x - x) + 'rad)' }} />{agent && agentLogo(name) ? <img className="ink-logo" src={agentLogo(name)} alt="" /> : name[0]}
      </button>
    })}
  </>
}

type Trail = { color: string; points: [number, number, number][] }
const linger = 700

/** Fading pointer strokes. They are drawn from live pointers and never saved. */
export function Laser({ awareness, mine, view }: { awareness?: Awareness; mine: { current: [number, number, number][] }; view: View }) {
  const trails = useRef(new Map<number, Trail>())
  const [, tick] = useState(0)
  const running = useRef(0)
  useEffect(() => {
    const run = () => {
      const now = performance.now()
      let busy = false
      for (const [id, trail] of trails.current) {
        trail.points = trail.points.filter(p => now - p[2] < linger)
        if (trail.points.length) busy = true
        else trails.current.delete(id)
      }
      mine.current = mine.current.filter(p => now - p[2] < linger)
      tick(n => n + 1)
      running.current = busy || mine.current.length ? requestAnimationFrame(run) : 0
    }
    const wake = () => { if (!running.current) running.current = requestAnimationFrame(run) }
    const changed = () => {
      if (!awareness) return
      for (const { id, laser, pointer, color } of readMates(awareness)) {
        if (!laser || !pointer) continue
        const trail = trails.current.get(id) ?? { color, points: [] }
        trail.points.push([pointer.x, pointer.y, performance.now()])
        trails.current.set(id, trail)
        wake()
      }
    }
    awareness?.on('change', changed)
    window.addEventListener('inkflow:laser', wake)
    return () => {
      cancelAnimationFrame(running.current)
      running.current = 0
      awareness?.off('change', changed)
      window.removeEventListener('inkflow:laser', wake)
    }
  }, [awareness, mine])
  const lines: Trail[] = [...trails.current.values(), { color: 'var(--seal)', points: mine.current }]
  return <>{lines.map((trail, i) => trail.points.length > 1 &&
    <path key={i} fill={trail.color} fillOpacity={.85} pointerEvents="none"
      d={inkPath(trail.points.map(p => [p[0], p[1]]), 7 / view.zoom)} />)}</>
}
