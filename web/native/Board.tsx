import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import * as Y from 'yjs'
import Cursor from 'kubai-icons-react/line/icons/cursor'
import Hand from 'kubai-icons-react/line/icons/hand'
import Pencil from 'kubai-icons-react/line/icons/pencil'
import Text from 'kubai-icons-react/line/icons/type'
import StickyNote from 'kubai-icons-react/line/icons/sticky-note'
import Square from 'kubai-icons-react/line/icons/square'
import Circle from 'kubai-icons-react/line/icons/circle'
import Arrow from 'kubai-icons-react/line/icons/arrow-up-right'
import Eraser from 'kubai-icons-react/line/icons/eraser'
import ZoomIn from 'kubai-icons-react/line/icons/zoom-in'
import ZoomOut from 'kubai-icons-react/line/icons/zoom-out'
import Expand from 'kubai-icons-react/line/icons/expand'
import Previous from 'kubai-icons-react/line/icons/chevron-left'
import Next from 'kubai-icons-react/line/icons/chevron-right'
import Trash from 'kubai-icons-react/line/icons/trash'
import Copy from 'kubai-icons-react/line/icons/copy'
import { HistoryTools, Tool, TopBar, usePeers, type Workspace } from './toolbar'
import { drawing, palette, Selection, Shape } from './shapes'
import { addShape, boardItems, editLabel, nativeData, readShapes, type BoardShape } from './model'
import { boardAnchors } from './anchors'
import { anchoredArrow, bounds, fitView, fromScreen, rect, toScreen, zoomAt, type Bounds, type Point, type View } from './geometry'

const tools = [
  ['select', Cursor, '选择', 'V'], ['hand', Hand, '平移', 'H'], ['pen', Pencil, '画笔', 'P'],
  ['note', StickyNote, '便签', 'N'], ['text', Text, '文字', 'T'], ['rect', Square, '矩形', 'R'],
  ['ellipse', Circle, '椭圆', 'O'], ['arrow', Arrow, '连线', 'A'], ['erase', Eraser, '橡皮擦', 'E'],
] as const

type Mode = typeof tools[number][0]
type Gesture =
  | { kind: 'pan'; start: Point; view: View; target?: string }
  | { kind: 'pinch'; center: Point; distance: number; view: View }
  | { kind: 'move' | 'resize'; start: Point; shapes: BoardShape[] }
  | { kind: 'select'; start: Point; ids: string[] }
  | { kind: 'erase'; ids: Set<string> }
  | { kind: 'draw'; start: Point; color: string; type: BoardShape['type']; points: Point[] }

const labelable = (shape: BoardShape) => shape.type !== 'arrow' && shape.type !== 'pen'
const readable = (shape: BoardShape) => labelable(shape) && !!shape.text?.trim()
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const eventPoint = (e: { clientX: number; clientY: number }, node: HTMLElement) => {
  const box = node.getBoundingClientRect()
  return { x: e.clientX - box.left, y: e.clientY - box.top }
}
const hit = (e: { clientX: number; clientY: number }) =>
  document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-shape]')?.getAttribute('data-shape')

function viewportOf(canvas: HTMLElement) {
  const width = canvas.clientWidth, height = canvas.clientHeight
  const compact = width < 600 || (width <= 960 && height <= 480)
  let top = 120, bottom = 120
  if (compact) {
    const header = canvas.parentElement!.querySelector<HTMLElement>('.ink-top')
    const zoom = canvas.parentElement!.querySelector<HTMLElement>('.ink-zoom')!
    top = (header?.offsetHeight ?? 0) + 12
    bottom = height - zoom.offsetTop + 20
    if (header && !header.classList.contains('ink-public') && width < 600) {
      // Dock starts at 64% on small screens. In portrait the palette needs its own row.
      const sideBySide = width >= 480 && height <= 480
      bottom = sideBySide ? Math.max(bottom, Math.ceil(height * 0.36) + 8) : bottom + 60
    }
  }
  const center = { x: width / 2, y: (height + top - bottom) / 2 }
  return { width, height, top, bottom, compact, center }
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

function RemotePointers({ awareness, view }: { awareness: Workspace['awareness']; view: View }) {
  const peers = usePeers(awareness, true)
  return <>{peers.map(({ pointer, name, color, id }) => {
    if (!pointer) return null
    const p = toScreen(pointer, view)
    return <div key={id} className="ink-pointer" aria-label={name + ' 的光标'} style={{ color, transform: 'translate(' + p.x + 'px,' + p.y + 'px)' }}>
      <svg width="20" height="21" viewBox="0 0 20 21"><path d="M2 2L17 12L10 13L6 19Z" fill="currentColor" stroke="white" strokeWidth="1.4" /></svg>
      <span style={{ backgroundColor: color }}>{name}</span>
    </div>
  })}</>
}

export default function Whiteboard(workspace: Workspace) {
  const { doc, awareness, readOnly } = workspace
  const canvas = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const items = boardItems(doc)
  const [shapes, setShapes] = useState(() => readShapes(doc))
  const [undo, setUndo] = useState<Y.UndoManager>()
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 })
  const [area, setArea] = useState<Viewport>()
  const [mode, setMode] = useState<Mode>(readOnly ? 'hand' : 'select')
  const [space, setSpace] = useState(false)
  const [selection, setSelection] = useState<string[]>([])
  const [editing, setEditing] = useState<string>()
  const [color, setColor] = useState(palette[0][1])
  const [noteColor, setNoteColor] = useState(palette[2][1])
  const [preview, setPreview] = useState<BoardShape[]>([])
  const [marquee, setMarquee] = useState<Bounds>()
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const gesture = useRef<Gesture | undefined>(undefined)
  const touches = useRef(new Map<number, Point>())
  const lastCursor = useRef(0)
  const drawingColor = mode === 'note' ? noteColor : color
  const painted = useMemo(() => {
    const patches = new Map(preview.map(s => [s.id, s]))
    const all = shapes.filter(s => !hidden.has(s.id)).map(s => patches.get(s.id) ?? s)
    if (patches.has('preview')) all.push(patches.get('preview')!)
    return all.map(s => anchoredArrow(s, all))
  }, [shapes, preview, hidden])
  const selected = painted.filter(s => selection.includes(s.id))
  const single = selected.length === 1 ? selected[0] : undefined
  const writing = painted.find(s => s.id === editing)
  const chosen = single?.color ?? drawingColor
  const [epoch] = useState(() => nativeData(workspace.project).epoch ?? '')
  useLayoutEffect(() => boardAnchors(canvas.current!, epoch, painted, view, setView, area),
    [epoch, painted, view, area])

  useLayoutEffect(() => {
    const node = canvas.current!
    let viewport = viewportOf(node)
    setArea(viewport)
    setView(initialView(readShapes(doc), viewport))
    const observer = new ResizeObserver(() => {
      const next = viewportOf(node)
      if (next.width === viewport.width && next.height === viewport.height) return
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
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const pointer = eventPoint(e, node)
      if (e.ctrlKey || e.metaKey || e.deltaMode || (Math.abs(e.deltaY) >= 70 && !e.deltaX && !e.shiftKey)) {
        const factor = Math.exp(Math.max(-1, Math.min(1, -e.deltaY * (e.ctrlKey ? 0.01 : 0.002))))
        setView(v => zoomAt(v, pointer, v.zoom * factor))
      } else {
        setView(v => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }))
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
  }, [doc, items, readOnly])

  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus({ preventScroll: true })
      input.current?.select()
    }
  }, [editing])

  function center() {
    return (area ?? viewportOf(canvas.current!)).center
  }
  function zoom(factor: number) {
    setView(zoomAt(view, center(), factor * view.zoom))
  }
  function fit() {
    setView(frame(painted, viewportOf(canvas.current!)))
  }
  function focusShape(shape?: BoardShape) {
    if (!area?.compact || !shape || !labelable(shape)) return
    const target = frame([shape], area)
    const corner = toScreen(shape, view)
    if (view.zoom < target.zoom * 0.8 || corner.x < 12 || corner.y < area.top ||
        corner.x + shape.w * view.zoom > area.width - 20 || corner.y + shape.h * view.zoom > area.height - area.bottom) {
      setView(target)
    }
  }
  function cancelGesture() {
    gesture.current = undefined
    setPreview([])
    setHidden(new Set())
    setMarquee(undefined)
  }
  function choose(tool: Mode) {
    cancelGesture()
    setMode(tool)
    setSelection([])
    setEditing(undefined)
    canvas.current?.focus({ preventScroll: true })
  }
  function commit(action: () => void) {
    if (readOnly) return
    undo?.stopCapturing()
    doc.transact(action)
    undo?.stopCapturing()
  }
  function create(shape: BoardShape) {
    const id = crypto.randomUUID()
    commit(() => addShape(items, { ...shape, id, order: (shapes.at(-1)?.order ?? 0) + 1 }))
    if (shape.type === 'pen') return
    setMode('select')
    setSelection([id])
    if (shape.type === 'note' || shape.type === 'text') setEditing(id)
  }
  function note(at: Point) {
    create(drawing({ type: 'note', start: at, color: noteColor, points: [] }, at, shapes, view.zoom))
  }
  function remove(ids: string[]) {
    commit(() => {
      ids.forEach(id => items.delete(id))
      // A line whose target has gone keeps its last visible endpoint.
      for (const s of painted) {
        const item = items.get(s.id)
        if (s.type !== 'arrow' || !item) continue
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
  function duplicate() {
    const ids = new Map(selected.map(s => [s.id, crypto.randomUUID()]))
    commit(() => selected.forEach((s, index) => addShape(items, {
      ...s, id: ids.get(s.id)!, x: s.x + 22, y: s.y + 22, order: (shapes.at(-1)?.order ?? 0) + index + 1,
      from: s.from && ids.get(s.from), to: s.to && ids.get(s.to),
    })))
    setSelection([...ids.values()])
  }
  function recolor(next: string) {
    if (mode === 'note' || single?.type === 'note') setNoteColor(next)
    else setColor(next)
    commit(() => selected.forEach(s => items.get(s.id)?.set('color', next)))
  }
  function moved(drag: Extract<Gesture, { kind: 'move' | 'resize' }>, point: Point) {
    const dx = point.x - drag.start.x, dy = point.y - drag.start.y
    return drag.shapes.map(s => {
      if (drag.kind === 'resize') return { ...s, w: Math.max(60, s.w + dx), h: Math.max(46, s.h + dy) }
      const next = { ...s, x: s.x + dx, y: s.y + dy }
      if (s.type === 'arrow') {
        if (!selection.includes(s.from ?? '')) delete next.from
        if (!selection.includes(s.to ?? '')) delete next.to
      }
      return next
    })
  }
  function move(next: BoardShape[]) {
    commit(() => next.forEach(s => {
      const item = items.get(s.id)
      if (!item) return
      for (const k of ['x', 'y', 'w', 'h', 'from', 'to'] as const) {
        if (s[k] === item.get(k)) continue
        if (s[k] === undefined) item.delete(k)
        else item.set(k, s[k])
      }
    }))
  }
  function begin(e: ReactPointer<HTMLDivElement>) {
    if (e.button > 1) return
    const node = e.currentTarget
    const screen = eventPoint(e, node)
    const start = fromScreen(screen, view)
    node.focus({ preventScroll: true })
    node.setPointerCapture(e.pointerId)
    touches.current.set(e.pointerId, screen)
    if (touches.current.size > 1) {
      const [a, b] = [...touches.current.values()]
      cancelGesture()
      gesture.current = { kind: 'pinch', center: midpoint(a, b), distance: distance(a, b) || 1, view }
      return
    }
    const target = e.target as Element
    const id = target.closest('[data-shape]')?.getAttribute('data-shape')
    if (readOnly || space || mode === 'hand' || e.button === 1) {
      gesture.current = { kind: 'pan', start: screen, view, target: readOnly && id ? id : undefined }
      return
    }
    if (mode === 'erase') {
      const ids = new Set(id ? [id] : [])
      gesture.current = { kind: 'erase', ids }
      setHidden(ids)
    } else if (mode !== 'select') {
      gesture.current = { kind: 'draw', start, type: mode, points: [start], color: drawingColor }
    } else if (target.closest('[data-resize]')) {
      gesture.current = { kind: 'resize', start, shapes: selected }
    } else if (id) {
      const ids = selection.includes(id) ? (e.shiftKey ? selection.filter(s => s !== id) : selection) :
        e.shiftKey ? [...selection, id] : [id]
      setSelection(ids)
      gesture.current = { kind: 'move', start, shapes: painted.filter(s => ids.includes(s.id)) }
    } else if (area?.compact && e.pointerType === 'touch') {
      setSelection([])
      gesture.current = { kind: 'pan', start: screen, view }
    } else {
      const ids = e.shiftKey ? selection : []
      setSelection(ids)
      gesture.current = { kind: 'select', start, ids }
    }
  }
  function pointerMove(e: ReactPointer<HTMLDivElement>) {
    const screen = eventPoint(e, e.currentTarget)
    const point = fromScreen(screen, view)
    if (awareness && e.timeStamp - lastCursor.current > 32) {
      awareness.setLocalStateField('pointer', point)
      lastCursor.current = e.timeStamp
    }
    const drag = gesture.current
    if (!drag || !touches.current.has(e.pointerId)) return
    touches.current.set(e.pointerId, screen)
    if (drag.kind === 'pan') {
      setView({ ...drag.view, x: drag.view.x + screen.x - drag.start.x, y: drag.view.y + screen.y - drag.start.y })
    } else if (drag.kind === 'pinch') {
      const [a, b] = [...touches.current.values()]
      if (!b) return
      const zoomed = zoomAt(drag.view, drag.center, drag.view.zoom * distance(a, b) / drag.distance)
      const next = midpoint(a, b)
      setView({ ...zoomed, x: zoomed.x + next.x - drag.center.x, y: zoomed.y + next.y - drag.center.y })
    } else if (drag.kind === 'erase') {
      const id = hit(e)
      if (id) setHidden(new Set(drag.ids.add(id)))
    } else if (drag.kind === 'draw') {
      if (drag.type === 'pen' && distance(point, drag.points.at(-1)!) * view.zoom > 1.5) drag.points.push(point)
      setPreview([drawing(drag, point, shapes, view.zoom)])
    } else if (drag.kind === 'select') {
      const box = rect(drag.start, point)
      setMarquee(box)
      const ids = painted.filter(s => {
        const b = bounds([s])
        return b.x <= box.x + box.w && b.y <= box.y + box.h && b.x + b.w >= box.x && b.y + b.h >= box.y
      }).map(s => s.id)
      setSelection([...new Set([...drag.ids, ...ids])])
    } else if (distance(drag.start, point) * view.zoom > 2) setPreview(moved(drag, point))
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
      }
      if (drag.kind === 'erase') remove([...drag.ids])
      if (drag.kind === 'draw') {
        if (drag.type === 'pen') drag.points.push(point)
        create(drawing(drag, point, shapes, view.zoom))
      }
      if (drag.kind === 'move' || drag.kind === 'resize') {
        if (distance(point, drag.start) * view.zoom > (e.pointerType === 'touch' ? 5 : 2)) move(moved(drag, point))
        else if (drag.kind === 'move' && drag.shapes.length === 1) focusShape(drag.shapes[0])
      }
    }
    cancelGesture()
    const remaining = [...touches.current.values()][0]
    if (remaining) gesture.current = { kind: 'pan', start: remaining, view }
  }

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || editing) return
      if (e.target !== document.body && !canvas.current?.contains(e.target as Node)) return
      const key = e.key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      if (!mod && key === '0') fit()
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
      } else if (mod && key === 'd' && selected.length) duplicate()
      else if (key === 'enter' && single && labelable(single)) setEditing(single.id)
      else if (key === 'delete' || key === 'backspace') remove(selection)
      else if (key.startsWith('arrow') && selected.length) {
        const step = e.shiftKey ? 10 : 1
        const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
        const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
        move(moved({ kind: 'move', start: { x: 0, y: 0 }, shapes: selected }, { x: dx, y: dy }))
      } else {
        const tool = tools.find(t => t[3].toLowerCase() === key)
        if (!tool || mod) return
        choose(tool[0])
      }
      e.preventDefault()
    }
    const release = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false) }
    const blur = () => setSpace(false)
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', blur)
    }
  })

  const spacing = view.zoom * (view.zoom < 0.3 ? 120 : view.zoom > 2 ? 12 : 24)
  const pages = useMemo(() => readOnly && area?.compact ? painted.filter(readable) : [], [area, painted, readOnly])
  const cursor = area && fromScreen(area.center, view)
  const index = area && cursor ? pages.findIndex(s => cursor.x >= s.x && cursor.x <= s.x + s.w &&
    cursor.y >= s.y && cursor.y <= s.y + s.h && view.zoom >= frame([s], area).zoom * 0.8) : -1
  return <>
    <TopBar workspace={workspace}>
      {tools.map(([key, icon, label, shortcut]) => <Tool key={key} icon={icon} shortcut={shortcut}
        label={label} active={mode === key} onClick={() => choose(key)} />)}
      <i />
      <HistoryTools undo={undo?.canUndo() ? () => undo.undo() : undefined} redo={undo?.canRedo() ? () => undo.redo() : undefined} />
    </TopBar>
    <div ref={canvas} className="ink-canvas" tabIndex={0} aria-label="白板画布"
      data-mode={space ? 'hand' : mode} onPointerDown={begin} onPointerMove={pointerMove}
      onPointerUp={end} onPointerCancel={end} onPointerLeave={() => awareness?.setLocalStateField('pointer', null)}
      onDoubleClick={e => {
        if (readOnly || mode !== 'select') return
        const id = hit(e)
        if (!id) note(fromScreen(eventPoint(e, e.currentTarget), view))
        else if (painted.some(s => s.id === id && labelable(s))) setEditing(id)
      }}
      style={{ backgroundSize: spacing + 'px ' + spacing + 'px', backgroundPosition: view.x + 'px ' + view.y + 'px' }}>
      <svg width="100%" height="100%">
        <g transform={'translate(' + view.x + ' ' + view.y + ') scale(' + view.zoom + ')'}>
          {painted.map(s => <Shape key={s.id} shape={s} editing={s.id === editing} />)}
          {selected.length > 0 && !editing && <Selection box={bounds(selected)} size={1 / view.zoom} resize={!!single && labelable(single)} />}
          {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="#16856916" stroke="#168569" strokeWidth={1 / view.zoom} />}
        </g>
      </svg>
      <RemotePointers awareness={awareness} view={view} />
    </div>
    {!readOnly && !shapes.length && mode === 'select' && !marquee &&
      <button className="ink-board-empty" onClick={() => note(fromScreen(center(), view))}>
        <StickyNote size={40} trigger="parent" color="#b3954c" />写下第一张便签
      </button>}
    {writing && <textarea ref={input} className={'ink-label ink-label-' + writing.type} aria-label="编辑文字" value={writing.text ?? ''}
      style={{ left: view.x + writing.x * view.zoom, top: view.y + writing.y * view.zoom, width: writing.w, height: writing.h,
        transform: 'scale(' + view.zoom + ')', color: writing.type === 'note' ? '#27332d' : writing.color }}
      onChange={e => {
        const item = items.get(writing.id)
        const node = e.currentTarget
        if (item) doc.transact(() => {
          editLabel(item, node.value)
          if (node.scrollHeight > writing.h + 1) item.set('h', node.scrollHeight + 4)
        })
      }}
      onKeyDown={e => {
        if (!e.nativeEvent.isComposing && (e.key === 'Escape' || (e.key === 'Enter' &&
            (e.metaKey || e.ctrlKey || (writing.type === 'text' && !e.shiftKey))))) {
          e.preventDefault()
          canvas.current?.focus()
        }
      }}
      onBlur={() => {
        setEditing(undefined)
        if (writing.type === 'text' && !writing.text?.trim()) remove([writing.id])
      }} />}
    {!readOnly && !editing && (selected.length || !['select', 'hand', 'erase'].includes(mode)) ?
      <div className="ink-palette ink-tools" role="toolbar" aria-label="颜色和操作">
        {palette.map(([label, hex]) => <button key={hex} aria-label={label} title={label}
          aria-pressed={hex === chosen} className="ink-swatch" onClick={() => recolor(hex)}
          onMouseDown={e => e.preventDefault()}><span style={{ backgroundColor: hex }} /></button>)}
        {selected.length > 0 && <>
          <i />
          {single && labelable(single) && <Tool icon={Text} label="编辑文字" onClick={() => setEditing(single.id)} />}
          <Tool icon={Copy} label="复制" shortcut="⌘ / Ctrl D" onClick={duplicate} />
          <Tool icon={Trash} label="删除" shortcut="Delete" onClick={() => remove(selection)} />
        </>}
      </div> : null}
    <div className="ink-zoom ink-tools" role="toolbar" aria-label="画布视图">
      <Tool icon={ZoomOut} label="缩小" shortcut="−" onClick={() => zoom(1 / 1.2)} />
      <button className="ink-tool" aria-label="实际大小" title="实际大小" onClick={() => zoom(1 / view.zoom)}>{Math.round(view.zoom * 100)}%</button>
      <Tool icon={ZoomIn} label="放大" shortcut="+" onClick={() => zoom(1.2)} />
      <i />
      <Tool icon={Expand} label="查看全部" shortcut="0" onClick={fit} />
    </div>
    {area && pages.length > 1 && <div className="ink-pages ink-tools" role="toolbar" aria-label="翻看白板">
      <Tool icon={Previous} label="上一项" disabled={index === 0}
        onClick={() => setView(frame([pages[index < 0 ? pages.length - 1 : index - 1]], area))} />
      <span aria-live="polite">{index < 0 ? pages.length + ' 项' : (index + 1) + ' / ' + pages.length}</span>
      <Tool icon={Next} label="下一项" disabled={index === pages.length - 1}
        onClick={() => setView(frame([pages[index + 1]], area))} />
    </div>}
  </>
}
