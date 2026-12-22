import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { fromHsv, hex, rgba, toHsv, written, type Hsv } from './color'

// The gestures of design tools: a number drags sideways, steps with the arrows (Shift by ten) and takes a sum such
// as 24+8. The idea and the arithmetic follow Anti Web Slop's editor (MIT, see THIRD_PARTY.md).

/** A small box beside the panel, over the page, so no row of the panel moves or is covered. */
function Float({ anchor, close, label, children }: { anchor: RefObject<HTMLElement | null>; close: () => void; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), latest = useRef(close)
  latest.current = close
  useLayoutEffect(() => {
    const node = box.current!, from = anchor.current!.getBoundingClientRect()
    const panel = anchor.current!.closest('.if-edit-panel')!.getBoundingClientRect()
    const width = node.offsetWidth, height = node.offsetHeight
    const sheet = innerWidth < 600
    node.style.left = (sheet ? Math.max(8, Math.min(from.left, innerWidth - width - 8)) : panel.left > width + 16 ? panel.left - width - 8 : panel.right + 8) + 'px'
    node.style.top = Math.max(8, sheet ? panel.top - height - 8 : Math.min(from.top - 8, innerHeight - height - 8)) + 'px'
  })
  useEffect(() => {
    const elsewhere = (event: Event) => {
      const at = event.target as Node
      if (!box.current?.contains(at) && !anchor.current?.contains(at)) latest.current()
    }
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      latest.current()
      anchor.current?.querySelector<HTMLElement>('button, input')?.focus()
    }
    addEventListener('pointerdown', elsewhere, true)
    addEventListener('keydown', key, true)
    return () => { removeEventListener('pointerdown', elsewhere, true); removeEventListener('keydown', key, true) }
  }, [])
  return <div ref={box} className="if-edit-float" role="group" aria-label={label}>{children}</div>
}

const round = (n: number) => Number(n.toFixed(3))

export function Num({ label, mark, value, mixed, step = 1, min = -9999, max = 9999, free, used, start, change }: {
  label: string; mark: ReactNode; value: string; mixed?: boolean; step?: number; min?: number; max?: number
  /** Also takes auto and percentages. */
  free?: boolean
  used?: number[]
  /** A new gesture begins, so undo treats it as its own step. */
  start: () => void
  change: (value: number | string) => void
}) {
  const [draft, write] = useState<string | null>(null)
  // The values in use are offered on arrival, and leave once a number is being typed or stepped.
  const [offering, offer] = useState(false)
  const input = useRef<HTMLInputElement>(null), wrap = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; from: number; moved: boolean }>(null)
  // The page reports a new value a frame later. Keys held down count from what was last asked, not from that.
  const asked = useRef({ seen: value, value: parseFloat(value) || 0 })
  if (asked.current.seen !== value) asked.current = { seen: value, value: parseFloat(value) || 0 }
  const now = () => asked.current.value
  const send = (next: number) => { asked.current.value = next; change(next) }
  const fit = (n: number) => round(Math.min(max, Math.max(min, Math.round(n / step) * step)))
  function accept() {
    if (draft === null) return
    write(null)
    const typed = draft.trim().replace('，', '.').replace(/px$/, '')
    const sum = /^(-?[\d.]+)\s*([-+*/])\s*([\d.]+)$/.exec(typed)
    let next: number | string = typed
    if (sum) {
      const a = Number(sum[1]), b = Number(sum[3])
      next = sum[2] === '+' ? a + b : sum[2] === '-' ? a - b : sum[2] === '*' ? a * b : b ? a / b : a
    } else if (typed && Number.isFinite(Number(typed))) next = Number(typed)
    if (typed === '' || !mixed && String(next) === value) return
    if (typeof next === 'number' && Number.isFinite(next)) { start(); change(round(Math.min(max, Math.max(min, next)))) }
    else if (free && /^(auto|\d+(\.\d+)?%)$/.test(typed)) { start(); change(typed) }
  }
  function key(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') { event.preventDefault(); offer(false); accept() }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); write(null); input.current!.blur() }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      offer(false)
      write(null)
      send(fit(now() + (event.key === 'ArrowUp' ? 1 : -1) * step * (event.shiftKey ? 10 : 1)))
    }
  }
  function down(event: PointerEvent) {
    // A finger scrolls the panel, so dragging a number is for a pointer only.
    if (event.button || event.pointerType === 'touch' || document.activeElement === input.current) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, from: now(), moved: false }
  }
  function move(event: PointerEvent) {
    const at = drag.current
    if (!at || !at.moved && Math.abs(event.clientX - at.x) < 3) return
    if (!at.moved) start()
    at.moved = true
    // A coarse step, such as a weight, takes a longer drag.
    send(fit(at.from + Math.round((event.clientX - at.x) / (step >= 10 ? 24 : 2)) * step * (event.shiftKey ? 10 : 1)))
  }
  function up() {
    if (drag.current && !drag.current.moved) input.current!.focus()
    drag.current = null
  }
  return <div className="if-edit-num" ref={wrap} title={label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
    <i aria-hidden="true">{mark}</i>
    <input ref={input} type="text" inputMode={free ? 'text' : 'decimal'} aria-label={label} autoComplete="off" spellCheck={false}
      value={draft ?? (mixed ? '混合' : value)} onChange={event => { offer(false); write(event.target.value) }} onKeyDown={key}
      onFocus={event => { event.target.select(); offer(true) }} onBlur={() => { accept(); offer(false) }} />
    {offering && !!used?.length && <Float anchor={wrap} close={() => offer(false)} label="页面里用过的值">
      <small>页面里用过</small>
      {/* The press must not take focus from the number. */}
      <div className="if-edit-used">{used.map(n => <button type="button" key={n} tabIndex={-1}
        onPointerDown={event => { event.preventDefault(); write(null); offer(false); start(); send(n) }}>{n}</button>)}</div>
    </Float>}
  </div>
}

export function Segmented({ label, value, options, change }: {
  label: string; value: string; options: { value: string; name: string; icon?: ReactNode }[]; change: (value: string) => void
}) {
  return <div className="if-edit-segmented" role="group" aria-label={label}>
    {options.map(option => <button type="button" key={option.value} aria-pressed={option.value === value} title={option.name}
      aria-label={option.name} onClick={() => change(option.value)}>{option.icon ?? option.name}</button>)}
  </div>
}

const places = ['左上', '中上', '右上', '左中', '正中', '右中', '左下', '中下', '右下']
export function Matrix({ x, y, change }: { x: number; y: number; change: (x: number, y: number) => void }) {
  return <div className="if-edit-matrix" role="group" aria-label="里面的元素靠哪里对齐">
    {places.map((name, i) => <button type="button" key={name} aria-label={'对齐到' + name} title={name} aria-pressed={i === y * 3 + x}
      onClick={() => change(i % 3, Math.floor(i / 3))} />)}
  </div>
}

/** A track dragged by the pointer or stepped by the arrows, standing in for the browser's own slider. */
function Track({ label, value, className, style, move, children }: {
  label: string; value: number; className: string; style?: React.CSSProperties
  move: (x: number, y: number) => void; children: ReactNode
}) {
  const at = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    move(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)), Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)))
  }
  return <div className={className} style={style} role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}
    onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); at(event) }}
    onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) at(event) }}>{children}</div>
}

function Picker({ value, change }: { value: string; change: (value: string) => void }) {
  const first = rgba(value)
  const [color, set] = useState<Hsv & { a: number }>(() => ({ ...toHsv(first), a: first.a || 1 }))
  const put = (next: Partial<Hsv & { a: number }>) => {
    const all = { ...color, ...next }
    set(all)
    change(written(fromHsv(all, all.a)))
  }
  const keys = (event: KeyboardEvent, across: (by: number) => void, down?: (by: number) => void) => {
    const by = (event.shiftKey ? 10 : 1) / 100
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') across(event.key === 'ArrowLeft' ? -by : by)
    else if (down && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) down(event.key === 'ArrowUp' ? by : -by)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  return <div className="if-edit-picker">
    <div onKeyDown={event => keys(event, by => put({ s: clamp(color.s + by) }), by => put({ v: clamp(color.v + by) }))}>
      <Track label="颜色深浅" value={color.v} className="if-edit-square" move={(x, y) => put({ s: x, v: 1 - y })}
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${color.h} 100% 50%))` }}>
        <i style={{ left: color.s * 100 + '%', top: (1 - color.v) * 100 + '%' }} />
      </Track>
    </div>
    <div onKeyDown={event => keys(event, by => put({ h: (color.h + by * 360 + 360) % 360 }))}>
      <Track label="色相" value={color.h / 360} className="if-edit-hue" move={x => put({ h: x * 359 })}><i style={{ left: color.h / 3.6 + '%' }} /></Track>
    </div>
    <div onKeyDown={event => keys(event, by => put({ a: clamp(color.a + by) }))}>
      <Track label="颜色的不透明度" value={color.a} className="if-edit-alpha" move={x => put({ a: Math.round(x * 100) / 100 })}
        style={{ backgroundImage: `linear-gradient(to right, transparent, ${written(fromHsv(color, 1))}), conic-gradient(var(--if-line) 25%, transparent 0 50%, var(--if-line) 0 75%, transparent 0)` }}>
        <i style={{ left: color.a * 100 + '%' }} /></Track>
    </div>
  </div>
}

const shown = (value: string) => {
  if (value === 'transparent') return '无'
  const code = value.slice(1, 7).toUpperCase()
  return value.length > 7 ? code + ' ' + Math.round(parseInt(value.slice(7), 16) / 2.55) + '%' : code
}

export function ColorField({ label, value, mixed, palette, start, change }: {
  label: string; value: string; mixed?: boolean; palette: string[]; start: () => void; change: (value: string) => void
}) {
  const [open, show] = useState(false)
  const [draft, write] = useState<string | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const colours = [...new Set(palette.map(hex).filter(item => item !== 'transparent'))].slice(0, 16)
  function accept() {
    if (draft === null) return
    write(null)
    const typed = draft.trim()
    const code = /^#?([\da-f]{6}([\da-f]{2})?)$/i.exec(typed)?.[1] ?? /^#?([\da-f])([\da-f])([\da-f])$/i.exec(typed)?.slice(1).map(c => c + c).join('')
    if (!code) return
    start()
    change('#' + code.toLowerCase())
  }
  return <div className="if-edit-colour" ref={wrap}>
    <button type="button" className="if-edit-swatch" aria-label={'选' + label} title={'选' + label} aria-expanded={open} onClick={() => { start(); show(!open) }}>
      <i style={{ background: mixed ? 'transparent' : value }} /></button>
    <input type="text" aria-label={label + '的色值'} autoComplete="off" spellCheck={false} value={draft ?? (mixed ? '混合' : shown(value))}
      onChange={event => write(event.target.value)} onFocus={event => event.target.select()} onBlur={accept}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); accept() }
        else if (event.key === 'Escape') { event.preventDefault(); write(null); event.currentTarget.blur() }
      }} />
    {open && <Float anchor={wrap} close={() => show(false)} label={label}>
      {colours.length > 0 && <><small>页面里的颜色</small>
        <div className="if-edit-palette">{colours.map(item => <button type="button" key={item} aria-label={shown(item)} title={shown(item)}
          aria-pressed={item === value} style={{ background: item }} onClick={() => { start(); change(item); show(false) }} />)}</div></>}
      <Picker value={value} change={change} />
    </Float>}
  </div>
}
