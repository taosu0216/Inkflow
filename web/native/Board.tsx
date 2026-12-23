import './board.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import * as Y from 'yjs'
import StickyNote from 'kubai-icons-react/line/icons/sticky-note'
import ZoomIn from 'kubai-icons-react/line/icons/zoom-in'
import ZoomOut from 'kubai-icons-react/line/icons/zoom-out'
import Expand from 'kubai-icons-react/line/icons/expand'
import Previous from 'kubai-icons-react/line/icons/chevron-left'
import Next from 'kubai-icons-react/line/icons/chevron-right'
import { boardFields, boardSize, composeNative, isConnector } from '../../src/native'
import { HistoryTools, Tool, TopBar, type Workspace } from './toolbar'
import { drawing, labelStyle, Outline, palette, Selection, Shape, type Styles } from './shapes'
import { addShape, boardItems, editLabel, nativeData, openNative, readShapes, type BoardShape } from './model'
import { MessageSquareText } from 'lucide-react'
import { boardAnchors } from './anchors'
import { shapeAnchor } from '../shell/anchors'
import {
  anchorAt, anchoredArrow, arrange, bounds, center as middleOf, curve, distance, fitView, fromScreen, isBox, midpoint, rect,
  relayer, resizeBox, rotate, snap, toScreen, zoomAt, type Arrange, type Bounds, type Guide, type Handle, type Layer, type Point, type View,
} from './geometry'
import { cameraOf, followView, Laser, leading, MateSelections, Pointers, readMates, shareSelection } from './board/presence'
import { StyleBar } from './board/StylePanel'
import { Notes } from './board/notes'
import { Arriving, Pictures, pictureSource, pictureTypes, usePictureUploads } from './board/picture'
import { clipboardFiles } from './doc/files/upload'
import { IconPicker, ShapeMenu, Toolbar, toolFor, type Mode } from './board/tools'

type Gesture =
  | { kind: 'pan'; start: Point; view: View; target?: string }
  | { kind: 'pinch'; center: Point; distance: number; view: View }
  | { kind: 'move'; start: Point; shapes: BoardShape[]; copies: Map<string, string>; only?: string[] }
  | { kind: 'resize'; start: Point; shapes: BoardShape[]; handle: Handle }
  | { kind: 'turn'; start: Point; shapes: BoardShape[] }
  | { kind: 'end'; start: Point; shape: BoardShape; end: 'from' | 'to' | 'bend' }
  | { kind: 'select'; start: Point; ids: string[] }
  | { kind: 'erase'; ids: Set<string> }
  | { kind: 'laser' }
  | { kind: 'draw'; start: Point; color: string; type: BoardShape['type']; points: Point[]; styles: Styles }
type Modifiers = { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; pointerType?: string }
type Change = { shapes: BoardShape[]; guides?: Guide[] }

const labelable = (shape: BoardShape) => shape.type !== 'pen' && shape.type !== 'icon' && shape.type !== 'image'
/** Pictures and frames have no colour to choose. */
const inked = (type: BoardShape['type']) => type !== 'image' && type !== 'frame'
const readable = (shape: BoardShape) => isBox(shape) && shape.type !== 'frame' && labelable(shape) && !!shape.text?.trim()
const eventPoint = (e: { clientX: number; clientY: number }, node: HTMLElement) => {
  const box = node.getBoundingClientRect()
  return { x: e.clientX - box.left, y: e.clientY - box.top }
}
const hit = (e: { clientX: number; clientY: number }) =>
  document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-shape]')?.getAttribute('data-shape')
const turned = (degrees: number) => Math.round((degrees % 360 + 360) % 360 * 10) / 10 % 360
const clipboardType = 'application/x-inkflow-board'
const clipboardWork = 'application/x-inkflow-room'
let clipboard = ''

function viewportOf(canvas: HTMLElement, readOnly: boolean) {
  const width = canvas.clientWidth, height = canvas.clientHeight
  // A phone held sideways has room beside its title, not above the thumb.
  const short = (width < 600 && height < 600) || (width <= 960 && height <= 480)
  const layout = short ? 'short' : width < 600 ? 'tall' : width < 960 ? 'medium' : 'wide'
  const compact = width < 600 || short
  let top = 84, bottom = 96
  if (compact) {
    const header = canvas.parentElement!.querySelector<HTMLElement>('.ink-top')
    const zoom = canvas.parentElement!.querySelector<HTMLElement>('.ink-zoom')!
    top = (header?.offsetHeight ?? 0) + 12
    bottom = height - zoom.offsetTop + 20
    if (!readOnly && layout === 'tall') bottom += 44
    if (header && !header.classList.contains('ink-public') && short) {
      // Dock starts at 64% on small screens. In portrait the palette needs its own row.
      const sideBySide = width >= 480 && height <= 480
      bottom = sideBySide ? Math.max(66, Math.ceil(height * 0.36) + 8) : bottom + (width < 480 ? 0 : 60)
    }
  } else if (layout === 'medium' && !readOnly) bottom = 150
  return { width, height, top, bottom, compact, layout, center: { x: width / 2, y: (height + top - bottom) / 2 } }
}

type Viewport = ReturnType<typeof viewportOf>
const frame = (shapes: BoardShape[], area: Viewport) => fitView(shapes, area.width, area.height, area)

function initialView(shapes: BoardShape[], area: Viewport) {
  const all = frame(shapes, area)
  // At less than 80%, a note's 18px type is smaller than 15px.
  if (!area.compact || all.zoom >= 0.8) return all
  const first = shapes.find(s => readable(s) && s.type !== 'text') ?? shapes.find(readable)
  return first ? frame([first], area) : all
}

/** Copies keep the arrows between them and form their own groups. */
function copied(shapes: BoardShape[], ids: Map<string, string>, dx: number, dy: number, order: number) {
  const groups = new Map<string, string>()
  return shapes.map((s, index): BoardShape => {
    const next = { ...s, id: ids.get(s.id)!, x: s.x + dx, y: s.y + dy, order: order + index + 1 }
    if (s.from) next.from = ids.get(s.from)
    if (s.to) next.to = ids.get(s.to)
    if (s.group) next.group = groups.get(s.group) ?? groups.set(s.group, crypto.randomUUID()).get(s.group)
    return next
  })
}

export default function Whiteboard(workspace: Workspace) {
  const { doc, awareness, readOnly } = workspace
  const canvas = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const items = boardItems(doc)
  const [shapes, setShapes] = useState(() => readShapes(doc))
  const [undo, setUndo] = useState<Y.UndoManager>()
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 })
  const [area, setArea] = useState<Viewport>()
  const [mode, setMode] = useState<Mode>(readOnly ? 'hand' : 'select')
  const [space, setSpace] = useState(false)
  const [selection, setSelection] = useState<string[]>([])
  const [entered, enter] = useState<string>()
  const [editing, setEditing] = useState<string>()
  const [color, setColor] = useState(palette[0][1])
  const [noteColor, setNoteColor] = useState(palette.find(p => p[0] === '金黄')![1])
  const [styles, setStyles] = useState<Styles>({ fill: 'semi', stroke: 'draw', size: 'm', font: 'sans', heads: 'end' })
  const [preview, setPreview] = useState<BoardShape[]>([])
  const [guides, setGuides] = useState<Guide[]>([])
  const [marquee, setMarquee] = useState<Bounds>()
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [popover, open] = useState<'shapes' | 'icons'>()
  const [menu, showMenu] = useState<Point>()
  // A finger or button is down on the canvas. The style bar stays out of the way until it lifts.
  const [held, hold] = useState(false)
  const chooser = useRef<HTMLInputElement>(null)
  const uploads = usePictureUploads(workspace.room, shape => {
    commit(() => addShape(items, { ...shape, order: (readShapes(doc).at(-1)?.order ?? 0) + 1 }))
    // Arrivals are selected, unless the person has picked up something else meanwhile.
    arrived.current.add(shape.id)
    setSelection(old => old.every(id => arrived.current.has(id)) ? [...old, shape.id] : old)
  })
  const arrived = useRef(new Set<string>())
  const source = useMemo(() => pictureSource(workspace.room, workspace.publishedId), [workspace.room?.id, workspace.room?.key, workspace.publishedId])
  const menuBox = useRef<HTMLDivElement>(null)
  // Where the keyboard was before a popover opened.
  const opener = useRef<HTMLElement | null>(null)
  const [following, follow] = useState<number>()
  const [chatting, chat] = useState<Point>()
  const gesture = useRef<Gesture | undefined>(undefined)
  const touches = useRef(new Map<number, Point>())
  const lastCursor = useRef(0)
  const pointer = useRef<Point | undefined>(undefined)
  const beam = useRef<[number, number, number][]>([])
  const drawingColor = mode === 'note' ? noteColor : color
  const painted = useMemo(() => {
    const patches = new Map(preview.map(s => [s.id, s]))
    const all = shapes.map(s => {
      const patch = patches.get(s.id)
      patches.delete(s.id)
      return patch ?? s
    })
    all.push(...patches.values())
    const lookup = new Map(all.map(s => [s.id, s]))
    // A line keeps its place while the eraser is over its target.
    return all.map(s => anchoredArrow(s, lookup)).filter(s => !hidden.has(s.id))
  }, [shapes, preview, hidden])
  const selected = painted.filter(s => selection.includes(s.id))
  const single = selected.length === 1 ? selected[0] : undefined
  const writing = painted.find(s => s.id === editing)
  const coloured = selected.filter(s => inked(s.type))
  const chosen = coloured.length && coloured.every(s => s.color === coloured[0].color) ? coloured[0].color
    : selected.length ? '' : drawingColor
  const compact = !!area?.compact
  const [epoch] = useState(() => nativeData(workspace.project).epoch ?? '')

  // Moving one's own view ends following a teammate.
  const navigate = useCallback((next: View | ((view: View) => View)) => {
    follow(undefined)
    setView(next)
  }, [])
  useLayoutEffect(() => { if (menu) menuBox.current?.focus({ preventScroll: true }) }, [menu])
  useLayoutEffect(() => boardAnchors(canvas.current!, epoch, painted, view, navigate, area),
    [epoch, painted, view, area, navigate])

  useLayoutEffect(() => {
    const node = canvas.current!
    let viewport = viewportOf(node, readOnly)
    node.dataset.layout = viewport.layout
    // The first pass may move the toolbars, which decides how much room the drawing has.
    viewport = viewportOf(node, readOnly)
    setArea(viewport)
    setView(initialView(readShapes(doc), viewport))
    const observer = new ResizeObserver(() => {
      if (node.clientWidth === viewport.width && node.clientHeight === viewport.height) return
      node.dataset.layout = viewportOf(node, readOnly).layout
      const next = viewportOf(node, readOnly)
      const dx = next.center.x - viewport.center.x, dy = next.center.y - viewport.center.y
      // Preserve a deliberate overview on rotation without resetting a user's pan.
      const all = viewport.compact || next.compact ? readShapes(doc) : []
      const before = all.length ? frame(all, viewport) : undefined
      setView(v => before && v.zoom === before.zoom && distance(v, before) < 1
        ? frame(all, next) : { ...v, x: v.x + dx, y: v.y + dy })
      setArea(next)
      viewport = next
    })
    observer.observe(node)
    // A fast swipe on a touchpad looks like a mouse wheel, so a pan in progress stays a pan.
    let panned = -Infinity
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      showMenu(undefined)
      const pointer = eventPoint(e, node)
      const notch = Math.abs(e.deltaY) >= 70 && !e.deltaX && !e.shiftKey && e.timeStamp - panned > 200
      if (e.ctrlKey || e.metaKey || e.deltaMode || notch) {
        const factor = Math.exp(Math.max(-1, Math.min(1, -e.deltaY * (e.ctrlKey ? 0.01 : 0.002))))
        navigate(v => zoomAt(v, pointer, v.zoom * factor))
      } else {
        panned = e.timeStamp
        navigate(v => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }))
      }
    }
    node.addEventListener('wheel', wheel, { passive: false })
    const history = readOnly ? undefined : new Y.UndoManager(items)
    setUndo(history)
    const changed = () => setShapes(readShapes(doc))
    items.observeDeep(changed)
    return () => {
      items.unobserveDeep(changed)
      history?.destroy()
      observer.disconnect()
      node.removeEventListener('wheel', wheel)
    }
  }, [doc, items, readOnly, navigate])

  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus({ preventScroll: true })
      input.current?.select()
    }
  }, [editing])

  // Presence stays in one small state per person. The server refuses more than 1200 bytes.
  useEffect(() => { if (awareness) shareSelection(awareness, selection) }, [awareness, selection])
  useEffect(() => { awareness?.setLocalStateField('laser', mode === 'laser' || undefined) }, [awareness, mode])
  useEffect(() => { awareness?.setLocalStateField('following', following) }, [awareness, following])
  const camera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (!awareness || !area || camera.current) return
    camera.current = setTimeout(() => {
      camera.current = undefined
      const node = canvas.current
      if (node) awareness.setLocalStateField('camera', cameraOf(latest.current, node.clientWidth, node.clientHeight))
    }, 120)
  }, [awareness, view, area])
  const latest = useRef(view)
  latest.current = view
  useEffect(() => () => {
    clearTimeout(camera.current)
    camera.current = undefined
  }, [awareness])
  useEffect(() => {
    if (!awareness || following === undefined || !area) return
    const track = () => {
      const mate = leading(readMates(awareness), following, awareness.clientID)
      if (!mate) follow(undefined)
      else if (mate.camera) setView(followView(mate.camera, area.width, area.height))
    }
    track()
    awareness.on('change', track)
    return () => awareness.off('change', track)
  }, [awareness, following, area])

  function center() {
    return (area ?? viewportOf(canvas.current!, readOnly)).center
  }
  function zoom(factor: number) {
    navigate(zoomAt(view, center(), factor * view.zoom))
  }
  function fit(targets = painted) {
    if (targets.length || !shapes.length) navigate(frame(targets, viewportOf(canvas.current!, readOnly)))
  }
  // Someone who may only comment has no toolbar over a shape, so pressing one offers that alone.
  const [asked, ask] = useState<string>()
  function remark(shape: BoardShape) {
    const anchor = shapeAnchor(epoch, shape.id)
    ask(undefined)
    if (anchor) workspace.onAnnotate?.(anchor, (shape.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 130))
  }
  function focusShape(shape?: BoardShape) {
    if (!area?.compact || !shape || !isBox(shape)) return
    const target = frame([shape], area)
    const corner = toScreen(shape, view)
    if (view.zoom < target.zoom * 0.8 || corner.x < 12 || corner.y < area.top ||
        corner.x + shape.w * view.zoom > area.width - 20 || corner.y + shape.h * view.zoom > area.height - area.bottom) {
      navigate(target)
    }
  }
  function cancelGesture() {
    gesture.current = undefined
    setPreview([])
    setGuides([])
    setHidden(new Set())
    setMarquee(undefined)
    hold(false)
  }
  function dismiss() {
    open(undefined)
    showMenu(undefined)
  }
  function reveal(name?: 'shapes' | 'icons') {
    if (name && !popover) opener.current = document.activeElement as HTMLElement | null
    open(name)
  }
  function choose(tool: Mode) {
    cancelGesture()
    dismiss()
    setMode(tool)
    setSelection([])
    enter(undefined)
    setEditing(undefined)
    canvas.current?.focus({ preventScroll: true })
  }
  function commit(action: () => void) {
    if (readOnly) return
    undo?.stopCapturing()
    doc.transact(action)
    undo?.stopCapturing()
  }
  const last = () => shapes.at(-1)?.order ?? 0

  function create(shape: BoardShape) {
    const id = crypto.randomUUID()
    // A frame goes behind the drawing that it surrounds.
    const order = shape.type === 'frame' ? (shapes[0]?.order ?? 0) - 1 : last() + 1
    commit(() => addShape(items, { ...shape, id, order }))
    if (shape.type === 'pen') return
    setMode('select')
    setSelection([id])
    if (shape.type === 'note' || shape.type === 'text') edit(id)
  }
  function place(type: BoardShape['type'], at: Point, extra: Styles = {}) {
    create(drawing({ type, start: at, color: type === 'note' ? noteColor : color, points: [], styles: { ...styles, ...extra } }, at, [], view.zoom))
  }
  function edit(id: string) {
    undo?.stopCapturing()
    setEditing(id)
  }
  function remove(ids: string[]) {
    if (!ids.length) return
    commit(() => {
      ids.forEach(id => items.delete(id))
      // A line whose target has gone keeps its last visible endpoint.
      for (const s of painted) {
        const item = items.get(s.id)
        if (!isConnector(s) || !item) continue
        if ((s.from && ids.includes(s.from)) || (s.to && ids.includes(s.to))) {
          if (s.from && ids.includes(s.from)) item.delete('from')
          if (s.to && ids.includes(s.to)) item.delete('to')
          for (const key of ['x', 'y', 'w', 'h'] as const) item.set(key, s[key])
        }
      }
    })
    setSelection([])
    setEditing(undefined)
  }
  function duplicate(dx = 22, dy = 22) {
    const ids = new Map(selected.map(s => [s.id, crypto.randomUUID()]))
    commit(() => copied(selected, ids, dx, dy, last()).forEach(s => addShape(items, s)))
    setSelection([...ids.values()])
  }
  function recolor(next: string) {
    if (mode === 'note' || single?.type === 'note') setNoteColor(next)
    else setColor(next)
    if (selected.length) commit(() => selected.forEach(s => items.get(s.id)?.set('color', next)))
  }
  function restyle(patch: Styles) {
    setStyles(current => ({ ...current, ...patch }))
    if (!selected.length || readOnly) return
    const write = () => selected.forEach(s => {
      const item = items.get(s.id), allowed = boardFields(s.type)
      for (const [key, value] of Object.entries(patch)) {
        if (item && allowed.includes(key as keyof BoardShape) && item.get(key) !== value) item.set(key, value)
      }
    })
    // Dragging the opacity slider is one step, like any other gesture.
    if ('opacity' in patch) doc.transact(write)
    else commit(write)
  }

  const groupOf = (id: string) => shapes.find(s => s.id === id)?.group
  function whole(ids: string[]) {
    const groups = new Set(ids.map(groupOf).filter(group => group && group !== entered))
    return groups.size ? [...new Set([...ids, ...shapes.filter(s => s.group && groups.has(s.group)).map(s => s.id)])] : ids
  }
  /** Frames carry the shapes that lie inside them. */
  function carried(ids: string[]) {
    const frames = painted.filter(s => s.type === 'frame' && ids.includes(s.id))
    if (!frames.length) return ids
    const inside = painted.filter(s => {
      const b = bounds([s])
      return frames.some(f => f.id !== s.id && b.x >= f.x && b.y >= f.y && b.x + b.w <= f.x + f.w && b.y + b.h <= f.y + f.h)
    })
    return [...new Set([...ids, ...inside.map(s => s.id)])]
  }
  function shifted(targets: BoardShape[], dx: number, dy: number) {
    const ids = new Set(targets.map(s => s.id))
    return targets.map(s => {
      const next = { ...s, x: s.x + dx, y: s.y + dy }
      if (isConnector(s)) {
        if (!ids.has(s.from ?? '')) delete next.from
        if (!ids.has(s.to ?? '')) delete next.to
      }
      return next
    })
  }

  function changed(drag: Gesture, point: Point, keys: Modifiers): Change {
    const free = keys.ctrlKey || keys.metaKey || keys.pointerType === 'touch'
    const reach = 6 / view.zoom
    if (drag.kind === 'move') {
      let dx = point.x - drag.start.x, dy = point.y - drag.start.y
      if (keys.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0
        else dx = 0
      }
      const ids = new Set(drag.shapes.map(s => s.id))
      const solid = drag.shapes.filter(s => !isConnector(s))
      let guides: Guide[] = []
      if (!free && solid.length) {
        const box = bounds(shifted(solid, dx, dy))
        const near = snap(box, neighbours(ids), reach)
        if (!keys.shiftKey || dx) dx += near.shift.x
        if (!keys.shiftKey || dy) dy += near.shift.y
        if (!keys.shiftKey) guides = near.guides
      }
      if (keys.altKey) {
        for (const s of drag.shapes) if (!drag.copies.has(s.id)) drag.copies.set(s.id, crypto.randomUUID())
        return { shapes: copied(drag.shapes, drag.copies, dx, dy, last()), guides }
      }
      return { shapes: shifted(drag.shapes, dx, dy), guides }
    }
    if (drag.kind === 'resize') {
      const { handle } = drag
      const one = drag.shapes.length === 1 ? drag.shapes[0] : undefined
      const box: BoardShape | Bounds = one ?? bounds(drag.shapes)
      const grip = rotate({
        x: box.x + box.w * (handle.includes('e') ? 1 : handle.includes('w') ? 0 : .5),
        y: box.y + box.h * (handle.includes('s') ? 1 : handle.includes('n') ? 0 : .5),
      }, middleOf(box), one?.rotation)
      const to = { x: grip.x + point.x - drag.start.x, y: grip.y + point.y - drag.start.y }
      const min = !one || one.type === 'pen' || one.type === 'icon' ? { w: 12, h: 12 }
        : one.type === 'note' || one.type === 'text' ? { w: 60, h: 46 } : { w: 24, h: 24 }
      const ratio = !one || one.type === 'image' || (one.type === 'icon' ? !keys.shiftKey : keys.shiftKey)
      const options = { ratio, centered: keys.altKey }
      let guides: Guide[] = []
      let next = resizeBox(box, handle, to, min, options)
      if (!free && one && !one.rotation && !options.ratio && !options.centered) {
        const edges = {
          x: handle.includes('e') ? [1] : handle.includes('w') ? [0] : [], y: handle.includes('s') ? [1] : handle.includes('n') ? [0] : [],
        }
        const near = snap(next, neighbours(new Set([one.id])), reach, edges)
        guides = near.guides
        next = resizeBox(box, handle, { x: to.x + near.shift.x, y: to.y + near.shift.y }, min, options)
      }
      const fx = next.w / (box.w || 1), fy = next.h / (box.h || 1)
      return { guides, shapes: drag.shapes.map(s => ({
        ...s, x: next.x + (s.x - box.x) * fx, y: next.y + (s.y - box.y) * fy, w: s.w * fx, h: s.h * fy,
        ...(s.points ? { points: s.points.map(([x, y]): [number, number] => [Math.round(x * fx * 10) / 10, Math.round(y * fy * 10) / 10]) } : {}),
      })) }
    }
    if (drag.kind === 'turn') {
      const one = drag.shapes.length === 1 ? drag.shapes[0] : undefined
      const origin = middleOf(one ?? bounds(drag.shapes))
      const angle = (p: Point) => Math.atan2(p.y - origin.y, p.x - origin.x) * 180 / Math.PI
      const before = one?.rotation ?? 0
      let turn = angle(point) - angle(drag.start)
      if (keys.shiftKey) turn = Math.round((before + turn) / 15) * 15 - before
      return { shapes: drag.shapes.map(s => {
        if (isConnector(s)) {
          const a = rotate(s, origin, turn), b = rotate({ x: s.x + s.w, y: s.y + s.h }, origin, turn)
          return { ...s, ...a, w: b.x - a.x, h: b.y - a.y }
        }
        const c = rotate(middleOf(s), origin, turn)
        return { ...s, x: c.x - s.w / 2, y: c.y - s.h / 2, rotation: turned((s.rotation ?? 0) + turn) || undefined }
      }) }
    }
    if (drag.kind === 'end') {
      const s = drag.shape
      if (drag.end === 'bend') {
        const length = Math.hypot(s.w, s.h) || 1
        const bend = ((point.x - s.x - s.w / 2) * s.h - (point.y - s.y - s.h / 2) * s.w) / length
        return { shapes: [{ ...s, bend: Math.abs(bend) < 8 / view.zoom ? undefined : Math.round(bend * 10) / 10 }] }
      }
      const other = drag.end === 'from' ? s.to : s.from
      const target = free && keys.pointerType !== 'touch' ? undefined : anchorAt(shapes, point)
      const bound = target === other ? undefined : target
      return { shapes: [drag.end === 'to' ? { ...s, w: point.x - s.x, h: point.y - s.y, to: bound }
        : { ...s, x: point.x, y: point.y, w: s.x + s.w - point.x, h: s.y + s.h - point.y, from: bound }] }
    }
    return { shapes: [] }
  }
  function neighbours(except: Set<string>) {
    const screen = area && rect(fromScreen({ x: 0, y: 0 }, view), fromScreen({ x: area.width, y: area.height }, view))
    return painted.filter(s => isBox(s) && !except.has(s.id)).map(s => bounds([s])).filter(b => !screen ||
      (b.x < screen.x + screen.w && b.x + b.w > screen.x && b.y < screen.y + screen.h && b.y + b.h > screen.y)).slice(-200)
  }
  /** Write only what this gesture changed, so a peer's edit to another property survives. */
  function save(next: BoardShape[], before: BoardShape[]) {
    if (!next.length) return
    const origins = new Map(before.map(s => [s.id, s]))
    commit(() => next.forEach(s => {
      const item = items.get(s.id), origin = origins.get(s.id)
      if (!item) {
        // A shape without an origin is a copy. Any other missing shape was deleted by a peer.
        if (!origin) addShape(items, s)
        return
      }
      for (const k of ['x', 'y', 'w', 'h', 'from', 'to', 'rotation', 'bend', 'points'] as const) {
        // A bound line is drawn from its targets, so its stored endpoints differ from what was dragged.
        if (s[k] === (origin && !isConnector(s) ? origin[k] : item.get(k))) continue
        if (s[k] === undefined) item.delete(k)
        else item.set(k, s[k])
      }
    }))
  }
  function nudge(moves: Map<string, Point>) {
    save(selected.filter(s => !isConnector(s) || (!s.from && !s.to)).flatMap(s => {
      const by = moves.get(s.id)
      return by ? shifted(painted.filter(p => carried([s.id]).includes(p.id)), by.x, by.y) : []
    }), painted)
  }
  function align(how: Arrange) {
    nudge(arrange(selected.filter(s => !isConnector(s) || (!s.from && !s.to)), how))
  }
  function layer(to: Layer) {
    const orders = relayer(shapes, selection, to)
    commit(() => orders.forEach((order, id) => items.get(id)?.set('order', order)))
  }
  function group(name?: string) {
    commit(() => selected.forEach(s => {
      const item = items.get(s.id)
      if (name) item?.set('group', name)
      else if (item?.has('group')) item.delete('group')
    }))
    enter(undefined)
  }

  function copyText() {
    const known = new Set(selection)
    const plain = selected.map(s => {
      const next = { ...s }
      if (!known.has(s.from ?? '')) delete next.from
      if (!known.has(s.to ?? '')) delete next.to
      return next
    })
    clipboard = JSON.stringify(plain)
    return selected.map(s => s.text).filter(Boolean).join('\n')
  }
  function copyOut() {
    copyText()
    // Raises the copy event below, which can write to the system clipboard.
    document.execCommand('copy')
  }
  function paste(json: string, at?: Point) {
    let fresh: BoardShape[]
    try {
      // Clipboard contents come from outside. They pass the same checks as an imported board.
      fresh = readShapes(openNative(composeNative({ kind: 'board', title: '剪贴板', shapes: JSON.parse(json) })))
    } catch { return false }
    if (!fresh.length) return false
    const box = bounds(fresh)
    const target = at ?? fromScreen(center(), view)
    const overlap = !at && shapes.some(s => s.x === fresh[0].x && s.y === fresh[0].y)
    const visible = area && box.x * view.zoom + view.x < area.width && (box.x + box.w) * view.zoom + view.x > 0 &&
      box.y * view.zoom + view.y < area.height && (box.y + box.h) * view.zoom + view.y > 0
    const [dx, dy] = !at && visible ? (overlap ? [22, 22] : [0, 0]) : [target.x - box.x - box.w / 2, target.y - box.y - box.h / 2]
    const ids = new Map(fresh.map(s => [s.id, crypto.randomUUID()]))
    const next = copied(fresh, ids, dx, dy, last())
    commit(() => next.forEach(s => addShape(items, s)))
    clipboard = JSON.stringify(next)
    setMode('select')
    setSelection([...ids.values()])
    return true
  }
  async function pasteBoard(json: string, from: string, text: string) {
    let next = json
    if (from && from !== workspace.room?.id) {
      try {
        const shapes = JSON.parse(json) as BoardShape[]
        const pictures = shapes.filter(s => s.type === 'image').map(s => s.src!)
        if (pictures.length) {
          const missing = await uploads.bring(from, pictures)
          next = JSON.stringify(shapes.filter(s => !missing.has(s.src!)))
        }
      } catch { /* Not our shapes. The checks in paste will say so. */ }
    }
    if (!paste(next)) pasteText(text)
  }
  function addPictures(files: File[], at = fromScreen(center(), view)) {
    if (readOnly || !files.length) return
    setMode('select')
    setSelection([])
    arrived.current.clear()
    void uploads.add(files, at)
  }
  function pasteText(text: string) {
    const lines = text.trim().slice(0, 4000)
    if (!lines) return
    const at = pointer.current ?? fromScreen(center(), view)
    const id = crypto.randomUUID()
    const count = lines.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 15)), 0)
    const w = 360, h = Math.max(48, count * 34 + 8)
    // Keep the whole paragraph above the tools when it fits there.
    const low = area ? fromScreen({ x: 0, y: area.height - area.bottom }, view).y : Infinity
    const high = area ? fromScreen({ x: 0, y: area.top }, view).y : -Infinity
    commit(() => addShape(items, { ...drawing({ type: 'text', start: at, color, points: [], styles }, at, [], 1), id,
      text: lines, x: at.x - w / 2, y: Math.max(high, Math.min(at.y - 24, low - h)), w, h, order: last() + 1 }))
    setMode('select')
    setSelection([id])
  }

  function begin(e: ReactPointer<HTMLDivElement>) {
    if (e.button > 1) return
    dismiss()
    chat(undefined)
    hold(true)
    const node = e.currentTarget
    const screen = eventPoint(e, node)
    const start = fromScreen(screen, view)
    node.focus({ preventScroll: true })
    node.setPointerCapture(e.pointerId)
    touches.current.set(e.pointerId, screen)
    if (touches.current.size > 1) {
      const [a, b] = [...touches.current.values()]
      cancelGesture()
      hold(true)
      gesture.current = { kind: 'pinch', center: midpoint(a, b), distance: distance(a, b) || 1, view }
      return
    }
    const target = e.target as Element
    const id = target.closest('[data-shape]')?.getAttribute('data-shape')
    if (readOnly || space || mode === 'hand' || e.button === 1) {
      gesture.current = { kind: 'pan', start: screen, view, target: readOnly && id ? id : undefined }
      return
    }
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle')
    if (mode === 'laser') {
      gesture.current = { kind: 'laser' }
      shine(start)
    } else if (mode === 'erase') {
      const ids = new Set(id ? whole([id]) : [])
      gesture.current = { kind: 'erase', ids }
      setHidden(ids)
    } else if (mode !== 'select') {
      gesture.current = { kind: 'draw', start, type: mode, points: [start], color: drawingColor, styles }
    } else if (handle === 'turn') {
      gesture.current = { kind: 'turn', start, shapes: selected }
    } else if (single && (handle === 'from' || handle === 'to' || handle === 'bend')) {
      gesture.current = { kind: 'end', start, shape: single, end: handle }
    } else if (handle) {
      gesture.current = { kind: 'resize', start, shapes: selected, handle: handle as Handle }
    } else if (id) {
      if (groupOf(id) !== entered) enter(undefined)
      const own = groupOf(id) && groupOf(id) === entered ? [id] : whole([id])
      // Pressing one of several selected shapes may start a drag of all. Without a drag it picks that one.
      const only = !e.shiftKey && selection.includes(id) && selection.length > own.length ? own : undefined
      const ids = selection.includes(id) ? (e.shiftKey ? selection.filter(s => !own.includes(s)) : selection) :
        e.shiftKey ? [...selection, ...own] : own
      setSelection(ids)
      const moving = carried(ids)
      gesture.current = { kind: 'move', start, shapes: painted.filter(s => moving.includes(s.id)), copies: new Map(), only }
    } else if (area?.compact && e.pointerType === 'touch') {
      setSelection([])
      gesture.current = { kind: 'pan', start: screen, view }
    } else {
      const ids = e.shiftKey ? selection : []
      setSelection(ids)
      enter(undefined)
      gesture.current = { kind: 'select', start, ids }
    }
  }
  function shine(point: Point) {
    beam.current.push([point.x, point.y, performance.now()])
    window.dispatchEvent(new Event('inkflow:laser'))
  }
  function pointerMove(e: ReactPointer<HTMLDivElement>) {
    const screen = eventPoint(e, e.currentTarget)
    const point = fromScreen(screen, view)
    pointer.current = point
    if (awareness && e.timeStamp - lastCursor.current > 32) {
      awareness.setLocalStateField('pointer', { x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 })
      lastCursor.current = e.timeStamp
    }
    const drag = gesture.current
    if (!drag || !touches.current.has(e.pointerId)) {
      if (mode === 'laser') shine(point)
      return
    }
    touches.current.set(e.pointerId, screen)
    if (drag.kind === 'pan') {
      navigate({ ...drag.view, x: drag.view.x + screen.x - drag.start.x, y: drag.view.y + screen.y - drag.start.y })
    } else if (drag.kind === 'pinch') {
      const [a, b] = [...touches.current.values()]
      if (!b) return
      const zoomed = zoomAt(drag.view, drag.center, drag.view.zoom * distance(a, b) / drag.distance)
      const next = midpoint(a, b)
      navigate({ ...zoomed, x: zoomed.x + next.x - drag.center.x, y: zoomed.y + next.y - drag.center.y })
    } else if (drag.kind === 'laser') shine(point)
    else if (drag.kind === 'erase') {
      const id = hit(e)
      if (id) {
        whole([id]).forEach(item => drag.ids.add(item))
        setHidden(new Set(drag.ids))
      }
    } else if (drag.kind === 'draw') {
      if (drag.type === 'pen') {
        const native = e.nativeEvent
        for (const event of native.getCoalescedEvents?.() ?? [native]) {
          const next = fromScreen(eventPoint(event, e.currentTarget), view)
          if (distance(next, drag.points.at(-1)!) * view.zoom > 1.5) drag.points.push(next)
        }
      }
      setPreview([drawing({ ...drag, even: e.shiftKey }, point, shapes, view.zoom)])
    } else if (drag.kind === 'select') {
      const box = rect(drag.start, point)
      setMarquee(box)
      const ids = painted.filter(s => {
        const b = bounds([s])
        if (s.type === 'frame') return b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h
        return b.x <= box.x + box.w && b.y <= box.y + box.h && b.x + b.w >= box.x && b.y + b.h >= box.y
      }).map(s => s.id)
      setSelection([...new Set([...drag.ids, ...whole(ids)])])
    } else if (preview.length || distance(drag.start, point) * view.zoom > 2) {
      const next = changed(drag, point, e)
      setPreview(next.shapes)
      setGuides(next.guides ?? [])
    }
  }
  function end(e: ReactPointer<HTMLDivElement>) {
    const drag = gesture.current
    touches.current.delete(e.pointerId)
    if (!drag) return
    const screen = eventPoint(e, e.currentTarget)
    const point = fromScreen(screen, view)
    if (e.type === 'pointerup') {
      if (drag.kind === 'pan' && drag.target && distance(screen, drag.start) < 5) {
        focusShape(painted.find(s => s.id === drag.target))
        ask(drag.target)
      }
      if (drag.kind === 'erase') remove([...drag.ids])
      if (drag.kind === 'draw') {
        if (drag.type === 'pen') drag.points.push(point)
        create(drawing({ ...drag, even: e.shiftKey }, point, shapes, view.zoom))
      }
      if ('start' in drag && (drag.kind === 'move' || drag.kind === 'resize' || drag.kind === 'turn' || drag.kind === 'end')) {
        if (distance(point, drag.start) * view.zoom > (e.pointerType === 'touch' ? 5 : 2)) {
          const next = changed(drag, point, e).shapes
          save(next, 'shapes' in drag ? drag.shapes : [drag.shape])
          if (drag.kind === 'move' && e.altKey) setSelection(selection.map(id => drag.copies.get(id) ?? id))
        } else if (drag.kind === 'move' && drag.only) setSelection(drag.only)
        else if (drag.kind === 'move' && drag.shapes.length === 1) focusShape(drag.shapes[0])
      }
    }
    cancelGesture()
    const remaining = [...touches.current.values()][0]
    if (remaining) {
      gesture.current = { kind: 'pan', start: remaining, view }
      hold(true)
    }
  }

  useEffect(() => {
    const idle = (target: EventTarget | null) => !editing && !chatting &&
      (target === document.body || !!canvas.current?.contains(target as Node))
    const keydown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape' && (popover || menu || following !== undefined)) {
        const back = popover && opener.current?.isConnected ? opener.current : canvas.current
        dismiss()
        follow(undefined)
        back?.focus({ preventScroll: true })
        e.preventDefault()
        return
      }
      if (!idle(e.target)) return
      const key = e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      if (e.altKey) {
        if (mod || readOnly) return
        const how = ({ KeyA: 'left', KeyH: 'center', KeyD: 'right', KeyW: 'top', KeyV: 'middle', KeyS: 'bottom' } as Record<string, Arrange>)[e.code]
        if (how && selected.length > 1) align(how)
        else if (e.code === 'BracketRight' && selected.length) layer('forward')
        else if (e.code === 'BracketLeft' && selected.length) layer('backward')
        else return
        e.preventDefault()
        return
      }
      if (!mod && (key === '0' || (e.shiftKey && e.code === 'Digit1'))) fit()
      else if (!mod && e.shiftKey && e.code === 'Digit2') fit(selected)
      else if (!mod && e.shiftKey && e.code === 'Digit0') zoom(1 / view.zoom)
      else if (!mod && ['+', '='].includes(key)) zoom(1.2)
      else if (!mod && key === '-') zoom(1 / 1.2)
      else if (readOnly) return
      else if (key === ' ') setSpace(true)
      else if (key === 'escape') choose('select')
      else if (mod && (key === 'z' || key === 'y')) {
        if (e.shiftKey || key === 'y') undo?.redo()
        else undo?.undo()
      } else if (mod && key === 'a') {
        setMode('select')
        setSelection(shapes.map(s => s.id))
      } else if (mod && key === 'g') {
        if (e.shiftKey) group()
        else if (selected.length > 1) group(crypto.randomUUID())
      } else if (mod && key === 'd' && selected.length) duplicate()
      else if (mod) return
      else if (key === ']' && selected.length) layer('front')
      else if (key === '[' && selected.length) layer('back')
      else if (key === '/' && awareness) {
        const at = pointer.current && toScreen(pointer.current, view)
        chat(at ?? center())
      } else if (key === 'i') reveal('icons')
      else if (key === 'enter' && single && labelable(single)) edit(single.id)
      else if (key === 'delete' || key === 'backspace') remove(selection)
      else if (key.startsWith('arrow') && selected.length) {
        const step = e.shiftKey ? 10 : 1
        const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
        const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
        const moving = carried(selection)
        save(shifted(painted.filter(s => moving.includes(s.id)), dx, dy), painted)
      } else {
        const tool = toolFor(key)
        if (!tool) return
        choose(tool)
      }
      e.preventDefault()
    }
    const release = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false) }
    const blur = () => setSpace(false)
    const copy = (e: ClipboardEvent) => {
      if (readOnly || !selected.length || !idle(e.target) || !e.clipboardData) return
      e.clipboardData.setData('text/plain', copyText())
      e.clipboardData.setData(clipboardType, clipboard)
      e.clipboardData.setData(clipboardWork, workspace.room?.id ?? '')
      e.preventDefault()
      if (e.type === 'cut') remove(selection)
    }
    const insert = (e: ClipboardEvent) => {
      if (readOnly || !idle(e.target) || !e.clipboardData) return
      e.preventDefault()
      const data = e.clipboardData
      const board = data.getData(clipboardType)
      const text = data.getData('text/plain')
      if (board) return void pasteBoard(board, data.getData(clipboardWork), text)
      const files = clipboardFiles(data)
      if (files.length) addPictures(files, pointer.current)
      else pasteText(text)
    }
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', blur)
    window.addEventListener('copy', copy)
    window.addEventListener('cut', copy)
    window.addEventListener('paste', insert)
    return () => {
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', blur)
      window.removeEventListener('copy', copy)
      window.removeEventListener('cut', copy)
      window.removeEventListener('paste', insert)
    }
  })

  const spacing = view.zoom * (view.zoom < 0.3 ? 120 : view.zoom > 2 ? 12 : 24)
  const pages = useMemo(() => readOnly && area?.compact ? painted.filter(readable) : [], [area, painted, readOnly])
  const cursor = area && fromScreen(area.center, view)
  const index = area && cursor ? pages.findIndex(s => cursor.x >= s.x && cursor.x <= s.x + s.w &&
    cursor.y >= s.y && cursor.y <= s.y + s.h && view.zoom >= frame([s], area).zoom * 0.8) : -1
  const history = !readOnly && <HistoryTools undo={undo?.canUndo() ? () => undo.undo() : undefined}
    redo={undo?.canRedo() ? () => undo.redo() : undefined} />
  const drawable = mode !== 'select' && mode !== 'hand' && mode !== 'erase' && mode !== 'laser' ? mode : undefined
  const fields = selected.length ? [...new Set(selected.flatMap(s => boardFields(s.type)))] : drawable ? boardFields(drawable) : []
  const shared: Styles = selected.length ? Object.fromEntries((['fill', 'stroke', 'size', 'font', 'align', 'heads', 'opacity'] as const).map(key => {
    const having = selected.filter(s => boardFields(s.type).includes(key))
    return [key, having.length && having.every(s => s[key] === having[0][key]) ? having[0][key] : undefined]
  })) : styles
  const dragging = preview.length > 0 || !!marquee
  const active = gesture.current
  const line = active?.kind === 'draw' || active?.kind === 'end' ? preview.find(isConnector) : undefined
  const targets = line ? painted.filter(s => s.id === line.from || s.id === line.to) : []
  const mate = following !== undefined && awareness ? readMates(awareness).find(m => m.id === following) : undefined
  const turnable = selected.length > 0 && selected.every(s => boardFields(s.type).includes('rotation') || (isConnector(s) && selected.length > 1))
  // The selection on screen with the room its handles take, so the style bar stays clear of both.
  const outline = selected.length && !compact ? bounds(selected) : undefined
  const around = outline && {
    x1: outline.x * view.zoom + view.x - 17, y1: outline.y * view.zoom + view.y - (turnable ? 40 : 18),
    x2: (outline.x + outline.w) * view.zoom + view.x + 17, y2: (outline.y + outline.h) * view.zoom + view.y + 18,
  }
  const offscreen = !!around && !!area && (around.x2 < 0 || around.y2 < 0 || around.x1 > area.width || around.y1 > area.height)
  const menuItems: [string, string, () => void, boolean?][] = menu ? [
    ...(single && labelable(single) ? [['编辑文字', 'Enter', () => edit(single.id)] as [string, string, () => void]] : []),
    ...(selected.length ? [
      ['剪切', '⌘X', () => { copyOut(); remove(selection) }], ['复制', '⌘C', () => copyOut()],
      ['复制一份', '⌘D', () => duplicate()],
    ] as [string, string, () => void][] : []),
    ['粘贴', '⌘V', () => { paste(clipboard, fromScreen(menu, view)) }, !clipboard],
    ...(selected.length ? [
      ['移到最顶层', ']', () => layer('front')], ['移到最底层', '[', () => layer('back')],
      ...(selected.length > 1 ? [['组合', '⌘G', () => group(crypto.randomUUID())]] : []),
      ...(selected.some(s => s.group) ? [['取消组合', '⇧⌘G', () => group()]] : []),
      ['删除', '⌫', () => remove(selection)],
    ] as [string, string, () => void][] : [
      ['全选', '⌘A', () => { setMode('select'); setSelection(shapes.map(s => s.id)) }], ['查看全部', '0', () => fit()],
    ] as [string, string, () => void][]),
  ] : []

  // A line's label has no box, so its field takes the size of the words around the middle of the line.
  const onLine = !!writing && isConnector(writing)
  const field = writing && (onLine ? { ...curve(writing).middle, w: undefined, h: undefined }
    : writing.type === 'frame' ? { x: writing.x, y: writing.y - 30, w: writing.w, h: 26 } : writing)

  return <>
    <TopBar workspace={workspace} onPeer={id => follow(old => old === id ? undefined : id)} following={following}>
      <Toolbar mode={mode} compact={compact} choose={choose} popover={popover} open={reveal} picture={() => chooser.current?.click()} />
      {area?.layout === 'short' && <><i />{history}</>}
    </TopBar>
    <div ref={canvas} className="ink-canvas" tabIndex={0} aria-label="白板画布"
      data-mode={space ? 'hand' : mode} data-dragging={dragging || undefined} onPointerDown={begin} onPointerMove={pointerMove}
      onPointerUp={end} onPointerCancel={end} onPointerLeave={() => {
        pointer.current = undefined
        awareness?.setLocalStateField('pointer', null)
      }}
      onContextMenu={e => {
        if (readOnly) return
        e.preventDefault()
        cancelGesture()
        touches.current.clear()
        const id = hit(e)
        if (mode !== 'select') setMode('select')
        if (!id) setSelection([])
        else if (!selection.includes(id)) setSelection(whole([id]))
        open(undefined)
        showMenu(eventPoint(e, e.currentTarget))
      }}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={e => {
        // Without this the browser leaves the board to show the file.
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        addPictures([...e.dataTransfer.files], fromScreen(eventPoint(e, e.currentTarget), view))
      }}
      onDoubleClick={e => {
        if (readOnly || mode !== 'select') return
        // The canvas holds the pointer, so the event does not say what lies under it.
        const under = document.elementFromPoint(e.clientX, e.clientY)
        const handle = under?.closest('[data-handle]')?.getAttribute('data-handle')
        // The middle handle of a line sits on its label.
        const id = handle === 'bend' ? single?.id : hit(e)
        const shape = painted.find(s => s.id === id)
        if (!shape) {
          if (!handle && !under?.closest('button')) place('text', fromScreen(eventPoint(e, e.currentTarget), view))
        } else if (shape.group && shape.group !== entered) {
          enter(shape.group)
          setSelection([shape.id])
        } else if (labelable(shape)) {
          setSelection([shape.id])
          edit(shape.id)
        }
      }}
      style={{ backgroundSize: spacing + 'px ' + spacing + 'px', backgroundPosition: view.x + 'px ' + view.y + 'px' }}>
      <svg width="100%" height="100%">
        <g transform={'translate(' + view.x + ' ' + view.y + ') scale(' + view.zoom + ')'}>
          <Pictures.Provider value={source}>{painted.map(s => <Shape key={s.id} shape={s} editing={s.id === editing} />)}</Pictures.Provider>
          <Arriving items={uploads.sending} />
          <MateSelections awareness={awareness} shapes={painted} size={1 / view.zoom} />
          {targets.map(s => <Outline key={s.id} shape={s} size={1.6 / view.zoom} />)}
          {selected.length > 0 && !editing && <Selection shapes={selected} size={1 / view.zoom} compact={compact}
            resize={!!single || selected.every(s => !isConnector(s) || (!s.from && !s.to))} turn={turnable} />}
          {guides.map((g, i) => <path key={i} className="ink-guide" d={'M' + g.from.x + ' ' + g.from.y + 'L' + g.to.x + ' ' + g.to.y} strokeWidth={1.2 / view.zoom} />)}
          {marquee && <rect className="ink-marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} strokeWidth={1 / view.zoom} />}
          <Laser awareness={awareness} mine={beam} view={view} />
        </g>
      </svg>
      <Pointers awareness={awareness} view={view} width={area?.width ?? 0} height={area?.height ?? 0} follow={follow} />
      {workspace.threads && !workspace.presenting && <Notes threads={workspace.threads} shapes={painted} epoch={epoch} view={view}
        width={area?.width ?? 0} height={area?.height ?? 0} open={id => workspace.onThread?.(id)} />}
    </div>
    {mate && <div className="ink-following" style={{ borderColor: mate.color }}>
      <button type="button" style={{ backgroundColor: mate.color }} onClick={() => follow(undefined)}>正在跟着 {mate.name} 看 · 停止</button>
    </div>}
    {uploads.problems.length > 0 && <div className="ink-warning ink-notice" role="status">
      {uploads.problems.map(problem => <p key={problem.text}>{problem.text}</p>)}
      {uploads.problems.some(problem => !problem.passing) && <button type="button" onClick={uploads.dismiss}>知道了</button>}
    </div>}
    <input ref={chooser} type="file" hidden multiple accept={pictureTypes.join(',')} onChange={e => {
      addPictures([...e.target.files ?? []])
      e.target.value = ''
    }} />
    {!readOnly && !shapes.length && mode === 'select' && !marquee && !popover &&
      <button className="ink-board-empty" onClick={() => place('note', fromScreen(center(), view))}>
        <StickyNote size={34} trigger="parent" />写下第一张便签
      </button>}
    {writing && field && <div className={'ink-writing ink-label ink-label-' + (isConnector(writing) ? 'line' : writing.type)}
      style={{ left: view.x + field.x * view.zoom, top: view.y + field.y * view.zoom, width: field.w, height: field.h,
        transform: 'scale(' + view.zoom + ')' + (onLine ? ' translate(-50%,-50%)' : writing.rotation && isBox(writing)
          ? ' translate(' + writing.w / 2 + 'px,' + writing.h / 2 + 'px) rotate(' + writing.rotation + 'deg) translate(' +
            -writing.w / 2 + 'px,' + -writing.h / 2 + 'px)' : ''), ...labelStyle(writing) }}>
      <div className="ink-mirror" ref={mirror} aria-hidden>{(writing.text ?? '') + '\u200b'}</div>
      <textarea ref={input} aria-label="编辑文字" value={writing.text ?? ''} spellCheck={false} rows={1} cols={1}
        onChange={e => {
          const item = items.get(writing.id)
          const { value } = e.currentTarget
          if (mirror.current) mirror.current.textContent = value + '\u200b'
          const room = mirror.current && isBox(writing) && writing.type !== 'frame'
            ? mirror.current.offsetHeight + (writing.type === 'note' ? 34 : writing.type === 'text' ? 8 : 22) : 0
          if (item) doc.transact(() => {
            editLabel(item, value)
            if (room > writing.h + 1) item.set('h', room)
          })
        }}
        onKeyDown={e => {
          if (!e.nativeEvent.isComposing && (e.key === 'Escape' || (e.key === 'Enter' &&
              (e.metaKey || e.ctrlKey || (['text', 'frame', 'arrow', 'line'].includes(writing.type) && !e.shiftKey))))) {
            e.preventDefault()
            canvas.current?.focus()
          }
        }}
        onBlur={() => {
          setEditing(undefined)
          undo?.stopCapturing()
          if (writing.type === 'text' && !writing.text?.trim()) remove([writing.id])
        }} />
    </div>}
    {chatting && awareness && <input className="ink-chat" aria-label="光标消息" placeholder="说点什么" maxLength={60} autoFocus
      style={{ left: chatting.x + 14, top: chatting.y + 14 }}
      onChange={e => awareness.setLocalStateField('chat', e.target.value)}
      onKeyDown={e => { if (!e.nativeEvent.isComposing && (e.key === 'Escape' || e.key === 'Enter')) canvas.current?.focus() }}
      onBlur={() => { awareness.setLocalStateField('chat', undefined); chat(undefined) }} />}
    {menu && <div ref={menuBox} className="ink-menu" role="menu" aria-label="图形操作" tabIndex={-1}
      onMouseDown={e => e.preventDefault()}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) showMenu(undefined) }}
      onKeyDown={e => {
        if (e.key === 'Tab') { e.preventDefault(); showMenu(undefined); canvas.current?.focus({ preventScroll: true }) }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault()
        const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const at = all.indexOf(document.activeElement as HTMLButtonElement)
        all.at(e.key === 'ArrowDown' ? (at + 1) % all.length : Math.max(at, 0) - 1)?.focus()
      }} style={{
      left: Math.min(menu.x, (area?.width ?? 0) - 200), top: Math.max(8, Math.min(menu.y, (area?.height ?? 0) - menuItems.length * 33 - 20)) }}>
      {menuItems.map(([label, shortcut, run, off]) => <button key={label} type="button" role="menuitem" disabled={off}
        onClick={() => { showMenu(undefined); canvas.current?.focus({ preventScroll: true }); run() }}><span>{label}</span><kbd>{shortcut}</kbd></button>)}
    </div>}
    {popover === 'shapes' && <ShapeMenu mode={mode} compact={compact} choose={choose} icons={() => open('icons')}
      picture={() => { dismiss(); canvas.current?.focus({ preventScroll: true }); chooser.current?.click() }} />}
    {popover === 'icons' && <IconPicker insert={icon => {
      open(undefined)
      canvas.current?.focus({ preventScroll: true })
      place('icon', fromScreen(center(), view), { icon })
    }} />}
    {!readOnly && area && !editing && !popover && !menu && !held && !dragging && !offscreen && (selected.length || drawable) ?
      <StyleBar key={selection.join() || mode} selected={selected} color={chosen} styles={shared} fields={fields} compact={compact}
        colorable={selected.length ? coloured.length > 0 : !!drawable && inked(drawable)} around={around}
        limits={{ width: area.width, height: area.height, top: 62, bottom: area.height - area.bottom + 20 }}
        editable={!!single && labelable(single)} recolor={recolor} restyle={restyle} edit={() => single && edit(single.id)}
        duplicate={() => duplicate()} align={align} layer={layer} comment={workspace.onAnnotate && selected.length ? () => remark(selected[selected.length - 1]) : undefined}
        remove={() => { remove(selection); canvas.current?.focus({ preventScroll: true }) }}
        leave={() => canvas.current?.focus({ preventScroll: true })}
        group={selected.length > 1 && !selected.every(s => s.group && s.group === selected[0].group) ? () => group(crypto.randomUUID()) : undefined}
        ungroup={selected.some(s => s.group) ? () => group() : undefined} /> : null}
    {readOnly && workspace.onAnnotate && !dragging && (() => {
      const shape = painted.find(s => s.id === asked)
      if (!shape) return null
      const box = bounds([shape]), spot = toScreen({ x: box.x, y: box.y + box.h }, view)
      return <div className="ink-shape-bar" style={{ left: Math.max(8, Math.min(spot.x, (area?.width ?? 0) - 90)), top: Math.max(8, Math.min(spot.y + 8, (area?.height ?? 0) - 60)) }}>
        <div className="ink-shape-strip"><button type="button" className="ink-tool" onClick={() => remark(shape)}><MessageSquareText size={16} /><b>评论</b></button></div></div>
    })()}
    <div className="ink-zoom ink-tools" role="toolbar" aria-label="画布视图">
      {area?.layout !== 'short' && history && <>{history}<i /></>}
      <Tool icon={ZoomOut} label="缩小" shortcut="−" onClick={() => zoom(1 / 1.2)} />
      <button className="ink-tool ink-percent" aria-label="实际大小" title="实际大小 · ⇧ 0" onMouseDown={e => e.preventDefault()} onClick={() => zoom(1 / view.zoom)}>{Math.round(view.zoom * 100)}%</button>
      <Tool icon={ZoomIn} label="放大" shortcut="+" onClick={() => zoom(1.2)} />
      <Tool icon={Expand} label="查看全部" shortcut="0" onClick={() => fit()} />
    </div>
    {area && pages.length > 1 && <div className="ink-pages ink-tools" role="toolbar" aria-label="翻看白板">
      <Tool icon={Previous} label="上一项" disabled={index === 0}
        onClick={() => navigate(frame([pages[index < 0 ? pages.length - 1 : index - 1]], area))} />
      <span aria-live="polite">{index < 0 ? pages.length + ' 项' : (index + 1) + ' / ' + pages.length}</span>
      <Tool icon={Next} label="下一项" disabled={index === pages.length - 1}
        onClick={() => navigate(frame([pages[index + 1]], area))} />
    </div>}
  </>
}
