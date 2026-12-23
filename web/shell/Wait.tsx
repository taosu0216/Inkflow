import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { lookOf, outline, sideRows, waitStyle, type Look } from '../../src/waiting'
import { readPreference, writePreference } from './api'

/** The page came with this style. A page that did not, such as the front page, gets it here. */
const Style = () => <style href="ink-wait" precedence="low">{waitStyle}</style>

// One wait passes through several parts of the program. They share a start, so that nothing fades in twice.
const first = document.querySelector('.ink-wait')
let began = performance.now() - Number(first?.getAnimations?.({ subtree: true })[0]?.currentTime ?? 0), left = first ? performance.now() + 3000 : -Infinity, shown = 0
/** The look the first response was drawn with. */
const firstLook = first ? [first.getAttribute('data-kind'), first.getAttribute('data-theme')].filter(Boolean).join(' ') : ''

/** The outline is wiped away from the top down, with the work already beneath it, so there is never an empty moment. */
let ghost: HTMLElement | undefined
function wipe(node: HTMLElement, at: number) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const { top, left: x, width, height } = node.getBoundingClientRect(), copy = node.cloneNode(true) as HTMLElement
  ghost?.remove()
  copy.removeAttribute('role')
  copy.setAttribute('aria-hidden', 'true')
  copy.dataset.over = 'done'
  copy.style.cssText = `position:fixed;inset:${top}px auto auto ${x}px;width:${width}px;height:${height}px;--at:${at}ms`
  ghost = copy
  document.body.appendChild(copy)
  setTimeout(() => copy.remove(), 400)
}

/** The shape of the work, in place of the work. It fills what is around it. */
export function Outline({ look, bar, open, over }: { look: Look; bar?: boolean; open?: boolean; /** Lies over a page that is loading, and fades once it has. */ over?: 'on' | 'done' }) {
  const [at] = useState(() => {
    const now = performance.now()
    if (!shown && now - left > 200) began = now
    return began - now
  })
  const box = useRef<HTMLDivElement>(null)
  const { kind, theme, html } = outline(look, { bar, open })
  useLayoutEffect(() => {
    const node = box.current!
    shown++
    // The same outline again, drawn by the next part of the program. There is nothing to wipe away.
    if (ghost?.dataset.kind === kind) ghost.remove()
    return () => {
      left = performance.now()
      shown--
      if (!over && left - began > 300) wipe(node, Math.round(began - left))
    }
  }, [])
  return <><Style /><div ref={box} className="ink-wait" role="status" aria-label="正在打开" data-kind={kind} data-theme={theme} data-open={open || undefined} data-over={over}
    style={{ '--at': Math.round(at) + 'ms' } as CSSProperties} dangerouslySetInnerHTML={{ __html: html }} /></>
}

/** A page in a frame is there once it has loaded. Until then its outline lies over it, but not for ever. */
export function Cover({ look, open, done }: { look: Look; open?: boolean; done: boolean }) {
  const [gone, leave] = useState(false), [late, stop] = useState(false)
  const over = done || late
  useEffect(() => { const timer = setTimeout(() => stop(true), 6000); return () => clearTimeout(timer) }, [])
  useEffect(() => { if (over) { const timer = setTimeout(() => leave(true), 360); return () => clearTimeout(timer) } }, [over])
  return gone ? null : <Outline look={look} open={open} over={over ? 'done' : 'on'} />
}

export const SideRows = ({ rail }: { rail: boolean }) => {
  const [at] = useState(() => Math.min(0, Math.round(began - performance.now())))
  return <><Style /><div className="ink-wait-side" data-side={rail ? 'rail' : undefined} aria-hidden="true" style={{ '--b': '#ecedf0', '--at': at + 'ms' } as CSSProperties} dangerouslySetInnerHTML={{ __html: sideRows }} /></>
}

const widths = ['88%', '64%', '94%', '72%', '80%', '56%', '91%', '68%']
/** The same for a list or a part of a page. `label` says to a screen reader what is on its way. */
export function Rows({ label, count = 4, shape = 'list', style }: { label: string; count?: number; shape?: 'talk' | 'list' | 'lines' | 'tiles' | 'box'; style?: CSSProperties }) {
  return <><Style /><div className="ink-rows" role="status" aria-label={label} data-shape={shape} style={style}>
    {Array.from({ length: shape === 'box' ? 1 : count }, (_, index) => shape === 'talk' || shape === 'list'
      ? <div key={index}><i /><div><i style={{ width: 24 + index * 7 % 16 + '%' }} /><i style={{ width: widths[index % 8] }} /></div></div>
      : <i key={index} style={shape === 'lines' ? { width: widths[index % 8] } : undefined} />)}
  </div></>
}

/** The words of a button that is working. They keep their place under the ring, so the button stays as wide as it was. */
export const Busy = ({ on, children }: { on: boolean; children: ReactNode }) => <><Style /><span className="ink-busy" data-on={on || undefined} aria-busy={on || undefined}><span>{children}</span>{on && <i aria-hidden="true" />}</span></>

function looks(): [string, Look][] {
  try { const kept = JSON.parse(readPreference('looks') || '[]'); return Array.isArray(kept) ? kept : [] } catch { return [] }
}
export const knownLook = (id?: string) => id && looks().find(item => item[0] === id)?.[1] || firstLook || 'document'
/** The kind is certain by now. The theme is still what is remembered. */
export const lookFor = (kind: string, id?: string) => { const look = knownLook(id), next = lookOf(kind); return next === 'document' && look.startsWith('document') ? look : next }
/** So that next time the wait has the shape of what is coming. */
export function keepLook(id: string, look: Look) {
  const kept = looks()
  if (kept[0]?.[0] === id && kept[0][1] === look) return
  writePreference('looks', JSON.stringify([[id, look], ...kept.filter(item => item[0] !== id)].slice(0, 60)))
}
