import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import ArrowLeft from 'kubai-icons-react/line/icons/arrow-left'
import ChevronUp from 'kubai-icons-react/line/icons/chevron-up'
import ChevronDown from 'kubai-icons-react/line/icons/chevron-down'
import Minus from 'kubai-icons-react/line/icons/minus'
import Plus from 'kubai-icons-react/line/icons/plus'
import Close from 'kubai-icons-react/line/icons/x'
import Link from 'kubai-icons-react/line/icons/link-2'
import { readPreference, writePreference } from './api'
import { dockPosition, panelPosition, type Point } from './geometry'

type Props = {
  title?: string
  children: ReactNode
  back?: () => void
  toggle: () => void
  close: () => void
  hidden?: boolean
} & ({ reader: true; create?: never; warning?: never; unread?: never } |
  { reader?: false; create: () => void; warning: boolean; unread: boolean })

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight }
}

function savedPosition(key: string): Point | undefined {
  try {
    const point = JSON.parse(readPreference(key))
    if (Number.isFinite(point?.x) && Number.isFinite(point?.y)) return point
  } catch { /* Use the bottom-right corner. */ }
}

export default function Dock({ title, children, back, toggle, create, close, warning, unread, hidden, reader }: Props) {
  const key = reader ? 'connections-dock' : 'dock'
  const [preference, setPreference] = useState(() => readPreference('compact'))
  const [position, move] = useState(() => savedPosition(key))
  const [screen, resize] = useState(viewport)
  const narrow = screen.width < 600
  const compact = reader || preference === 'yes'
  const slim = !reader && narrow && !preference
  const atEdge=reader&&narrow&&!position
  const [box, measure] = useState({ width: 160, height: 50 })
  const drag = useRef<{ pointer: number; start: Point; origin: Point } | null>(null)
  const moved = useRef(false)
  const dock = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const update = () => {
      resize(viewport())
      if (dock.current) measure({ width: dock.current.offsetWidth, height: dock.current.offsetHeight })
    }
    update()
    window.addEventListener('resize', update)
    const observer = new ResizeObserver(update)
    if (dock.current) observer.observe(dock.current)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [hidden])

  useLayoutEffect(() => {
    if (title) {
      panel.current?.scrollTo(0, 0)
      if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true })
    }
  }, [title])

  const gap = narrow ? 12 : 24
  const origin = atEdge?{x:screen.width-32,y:Math.round(screen.height*.47)}:dockPosition(position ?? {
    x: screen.width - box.width - gap,
    y: narrow || reader ? Math.round(screen.height * .64) : screen.height - box.height - gap,
  }, screen, box)
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    event.currentTarget.setPointerCapture(event.pointerId)
    moved.current = false
    drag.current = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin }
  }
  function follow(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current
    if (!active || active.pointer !== event.pointerId) return
    const dx = event.clientX - active.start.x
    const dy = event.clientY - active.start.y
    if (!moved.current && Math.hypot(dx, dy) < 5) return
    moved.current = true
    move(dockPosition({ x: active.origin.x + dx, y: active.origin.y + dy }, screen, box))
  }
  function finish() {
    if (moved.current && drag.current) writePreference(key, JSON.stringify(origin))
    drag.current = null
  }
  function collapse(value: boolean) {
    setPreference(value ? 'yes' : 'no')
    writePreference('compact', value ? 'yes' : 'no')
    if (value) close()
    button.current?.focus({ preventScroll: true })
  }
  return <>
    <div className={'if-launch' + (compact ? ' is-compact' : '')+(atEdge?' is-edge':'')} ref={dock}
      style={{ top: origin.y, left: origin.x, visibility: hidden ? 'hidden' : undefined }}>
      <button className="if-trigger" ref={button} aria-expanded={Boolean(title)}
        aria-label={reader ? (title ? '关闭我的连接' : '我的连接') : (title ? '关闭 inkFlow 菜单' : '展开 inkFlow 菜单')}
        title={reader ? '我的连接 · 拖动可移动' : title ? '关闭菜单 · 拖动可移动' : 'inkFlow · 点击打开，拖动可移动'}
        onPointerDown={start} onPointerMove={follow} onPointerUp={finish} onPointerCancel={finish}
        onClick={event => {
          if (moved.current && event.detail) return
          toggle()
        }}>
        {reader ? <Link trigger="auto" size={22} /> : <img src="/inkflow.svg" alt="" width="30" height="30" draggable={false} />}
        {!compact && !slim && <><span>inkFlow</span>{title ? <ChevronDown trigger="auto" size={15} /> : <ChevronUp trigger="auto" size={15} />}</>}
        {(warning || unread) && <i className="if-badge" aria-label={warning ? '有未保存的更改' : '有新评论'} />}
      </button>
      {!compact && <>
        <button onClick={create} aria-label={title ? '快捷新建' : '新建作品'} title="新建作品"><Plus trigger="auto" size={19} /></button>
        {!slim && <button onClick={() => collapse(true)} aria-label="收起悬浮入口" title="收成图标"><Minus trigger="auto" size={16} /></button>}
      </>}
    </div>
    {title && <section className="if-panel" role="dialog" aria-labelledby="if-title"
      style={{ ...panelPosition({ ...origin, ...box }, screen), visibility: hidden ? 'hidden' : undefined }}>
      <header className="if-head">
        {back ? <button className="if-icon" onClick={back} aria-label="返回菜单"><ArrowLeft size={18} trigger="auto" /></button>
          : <img src="/inkflow.svg" width="24" height="24" alt="" />}
        <h2 id="if-title">{title}</h2>
        {!reader && !back && <button className="if-quiet" onClick={() => collapse(!compact)}>{compact ? '展开入口' : '收成图标'}</button>}
        <button className="if-icon" onClick={() => { close(); button.current?.focus() }} aria-label="关闭面板">
          <Close trigger="auto" size={18} />
        </button>
      </header>
      <div className="if-content" ref={panel} tabIndex={-1}>{children}</div>
    </section>}
  </>
}
