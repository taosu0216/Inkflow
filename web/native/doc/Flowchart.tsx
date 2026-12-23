import { Rows } from '../../shell/Wait'
import { useContext, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { ArrowDownFromLine, ArrowRightFromLine, Diamond, Plus, Spline, Tag, Trash2 } from 'lucide-react'
import { DocumentContext } from './blocks'
import { addStep, arrowName, changeArrow, changeStep, isDecision, parseFlow, removeStep, tidy, writeFlow, type Flow } from './flow'
import { fresh } from './fresh'
import { mergeText } from './merge'

/** Places are fractions of the drawing, so they hold at any width. */
type Spot = { left: number; top: number; width: number; height: number }
type Drawing = { url: string; wide: number; nodes: Map<string, Spot>; arrows: Map<string, Spot> }

/** Where the drawing put each step and each word on an arrow. */
function spots(image: Element) {
  const [x, y, width, height] = (image.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  const nodes = new Map<string, Spot>(), arrows = new Map<string, Spot>()
  const spot = (left: number, top: number, w: number, h: number): Spot => ({ left: (left - x) / width, top: (top - y) / height, width: w / width, height: h / height })
  for (const node of image.querySelectorAll('g.node[data-id]')) {
    const [, cx, cy] = /translate\(([-\d.]+)[, ]+([-\d.]+)\)/.exec(node.getAttribute('transform') ?? '') ?? [0, 0, 0]
    const rect = node.querySelector('rect'), shape = node.querySelector('polygon, circle, ellipse, path')
    const points = (shape?.getAttribute('points') ?? '').split(/\s+/).map(point => point.split(',').map(Number)).filter(point => point.length === 2)
    const span = (axis: number) => points.length ? Math.max(...points.map(point => point[axis])) - Math.min(...points.map(point => point[axis])) : 0
    const w = Number(rect?.getAttribute('width')) || span(0) || Number(shape?.getAttribute('r')) * 2 || 120
    const h = Number(rect?.getAttribute('height')) || span(1) || Number(shape?.getAttribute('r')) * 2 || 48
    nodes.set(node.getAttribute('data-id')!, spot(Number(cx) - w / 2, Number(cy) - h / 2, w, h))
  }
  for (const label of image.querySelectorAll('g.edgeLabel[data-id]')) {
    const rect = label.querySelector('rect')
    if (rect) arrows.set(label.getAttribute('data-id')!, spot(Number(rect.getAttribute('x')), Number(rect.getAttribute('y')), Number(rect.getAttribute('width')), Number(rect.getAttribute('height'))))
  }
  return { wide: Math.ceil(width), nodes, arrows }
}

let drawing: Promise<unknown> = Promise.resolve()
let serial = 0
// The renderer keeps global settings, so drawings queue instead of overlapping.
function drawDiagram(source: string, dark: boolean): Promise<Drawing> {
  const result = drawing.then(async () => {
    const { default: mermaid } = await import('mermaid')
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict',
      suppressErrorRendering: true, theme: 'base', fontFamily: 'system-ui, "PingFang SC", sans-serif',
      themeVariables: dark ? { darkMode: true, background: '#1b1a18', primaryColor: '#2b2926', primaryTextColor: '#ece8df', primaryBorderColor: '#6f6a60', lineColor: '#a39d90', textColor: '#ece8df' }
        : { background: '#ffffff', primaryColor: '#f5f5f7', primaryTextColor: '#1a1b1e', primaryBorderColor: '#b4b7bd', lineColor: '#6d7076', textColor: '#1a1b1e' } })
    const { svg } = await mermaid.render('ink-diagram-' + ++serial, source)
    const image = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    const [, , width, height] = (image.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
    if (width && height) {
      image.setAttribute('width', String(Math.ceil(width)))
      image.setAttribute('height', String(Math.ceil(height)))
    }
    return { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(image)), ...spots(image) }
  })
  drawing = result.catch(() => {})
  return result
}

function useDrawing(source: string) {
  const { dark } = useContext(DocumentContext)
  const [picture, show] = useState<Drawing>()
  const [failed, fail] = useState(false)
  const first = useRef(true)
  useEffect(() => {
    let current = true
    const timer = setTimeout(() => {
      if (!source.trim()) { show(undefined); fail(false); return }
      drawDiagram(source, dark).then(next => { if (current) { show(next); fail(false) } }, () => { if (current) fail(true) })
    }, first.current ? 0 : 200)
    first.current = false
    return () => { current = false; clearTimeout(timer) }
  }, [source, dark])
  return { picture, failed }
}

type Target = { step: string } | { arrow: number }

/** What the drawing needs in order to be changed by pointing at it. */
export type FlowEdit = {
  /** The text as it is at this moment, with what others have just written. */
  read: () => string
  write: (next: string) => void
  undo: (redo: boolean) => void
  /** Hand the keyboard back to the words below. */
  leave: () => void
  remove: () => void
}

export function Diagram({ source, edit }: { source: string; edit?: FlowEdit }) {
  const { picture, failed } = useDrawing(source)
  const flow = edit ? parseFlow(source) : undefined
  // An image cannot run scripts or reach the page, whatever the diagram text contains.
  const image = picture && <img src={picture.url} alt="流程图" draggable={false} />
  return <div className="ink-diagram" data-stale={failed || undefined}>
    {flow && edit ? <FlowEditor flow={flow} picture={picture} edit={edit}>{image}</FlowEditor> : image}
    {failed && <p role="status">流程图写法有误，改好后会重新画出。</p>}
    {!picture && !failed && <Rows label="正在画图" shape="box" style={{ '--tall': '220px' } as CSSProperties} />}
  </div>
}

const pin = ({ left, top, width, height }: Spot): CSSProperties => ({ left: left * 100 + '%', top: top * 100 + '%', width: width * 100 + '%', height: height * 100 + '%' })

function FlowEditor({ flow, picture, edit, children }: { flow: Flow; picture?: Drawing; edit: FlowEdit; children: React.ReactNode }) {
  const [at, select] = useState<Target>()
  const [draft, type] = useState('')
  const [linking, link] = useState(false)
  // What the field held when it opened. Someone else may write meanwhile.
  const open = useRef<{ at?: Target; base: string; draft: string }>({ base: '', draft: '' })
  const root = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null), place = useRef<Spot>(undefined)

  const current = () => parseFlow(edit.read())
  const write = (next: Flow) => edit.write(writeFlow(next))
  const labelOf = (flow: Flow, target: Target) => 'step' in target ? flow.nodes.find(node => node.id === target.step)?.label : flow.edges[target.arrow]?.label
  const node = at && 'step' in at ? flow.nodes.find(node => node.id === at.step) : undefined
  const incoming = node ? flow.edges.findIndex(edge => edge.to === node.id) : -1

  function commit() {
    const { at, base, draft } = open.current, now = current()
    if (!at || !now || draft === base) return
    const theirs = labelOf(now, at)
    if (theirs === undefined) return
    const next = tidy(mergeText(base, draft, theirs))
    open.current.base = open.current.draft = next
    if (next !== theirs) write('step' in at ? changeStep(now, at.step, { label: next }) : changeArrow(now, at.arrow, next))
  }
  function go(target: Target | undefined) {
    const now = current()
    const label = target && now ? labelOf(now, target) ?? '' : ''
    open.current = { at: target, base: label, draft: label }
    type(label)
    select(target)
    link(false)
  }
  /** Saves the field. A step added and left without a word is taken out again. */
  function settle() {
    commit()
    const { at } = open.current, now = current()
    if (at && now && 'step' in at && !open.current.draft.trim() && now.edges.some(edge => edge.to === at.step) && !now.edges.some(edge => edge.from === at.step)) write(removeStep(now, at.step))
  }
  function close(focus = true) {
    settle()
    go(undefined)
    if (focus) edit.leave()
  }
  function next(from: string) {
    commit()
    const now = current()
    if (!now) return
    const added = addStep(now, from)
    write(added.flow)
    go({ step: added.id })
  }
  function drop(id: string) {
    const now = current()
    if (!now) return
    const back = now.edges.find(edge => edge.to === id && edge.from !== id)?.from
    const rest = removeStep(now, id)
    open.current = { base: '', draft: '' }
    if (!rest.nodes.length) { edit.remove(); return }
    write(rest)
    go({ step: back ?? rest.nodes[0].id })
  }
  function pick(id: string) {
    if (!linking || !node) { settle(); go({ step: id }); return }
    commit()
    const now = current()
    if (now && id !== node.id && !now.edges.some(edge => edge.from === node.id && edge.to === id)) write({ ...now, edges: [...now.edges, { from: node.id, to: id, arrow: '-->', label: '' }] })
    go({ step: node.id })
  }

  // Whatever was just opened takes the keyboard, with its words selected.
  useEffect(() => {
    if (!at) return
    field.current?.focus({ preventScroll: true })
    field.current?.select()
    // The actions for this step are under the drawing, clear of the tools at the foot of the page.
    root.current?.scrollIntoView({ block: 'nearest' })
  }, [at])
  // On a narrow page the drawing scrolls sideways, and follows the step being written.
  useEffect(() => { if (at) field.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [at, picture])
  // Just put in from the menu, so the first step waits for its words.
  useEffect(() => {
    if (!fresh.flow) return
    fresh.flow = false
    go({ step: flow.nodes[0].id })
  }, [])

  function key(event: KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation()
    if (event.nativeEvent.isComposing || !at) return
    const command = event.metaKey || event.ctrlKey
    if (command && event.key.toLowerCase() === 'z' && draft === open.current.base) {
      event.preventDefault()
      edit.undo(event.shiftKey)
      requestAnimationFrame(() => { const now = current(); const label = now && labelOf(now, at); if (label !== undefined) { open.current.base = open.current.draft = label; type(label) } else go(undefined) })
    } else if (event.key === 'Escape') { event.preventDefault(); if (linking) link(false); else close() }
    else if (event.key === 'Enter') {
      event.preventDefault()
      if (!('step' in at)) { commit(); go({ step: flow.edges[at.arrow].to }) }
      else if (draft.trim()) next(at.step)
      else close()
    } else if (event.key === 'Backspace' && !draft && 'step' in at) { event.preventDefault(); drop(at.step) }
    else if (event.key === 'Tab' && 'step' in at) {
      const index = flow.nodes.findIndex(node => node.id === at.step) + (event.shiftKey ? -1 : 1)
      if (!flow.nodes[index]) return
      event.preventDefault()
      pick(flow.nodes[index].id)
    }
  }

  // A step not drawn yet keeps the field where the last one was, so typing is never lost.
  const spot = at && ('step' in at ? picture?.nodes.get(at.step) : picture?.arrows.get(arrowName(flow, at.arrow) ?? ''))
  if (spot) place.current = spot
  const where = at ? spot ?? place.current : undefined
  const across = flow.direction === 'LR' || flow.direction === 'RL'
  const tool = (label: string, Icon: typeof Plus, run: () => void, pressed?: boolean) =>
    <button type="button" aria-pressed={pressed} onMouseDown={event => event.preventDefault()} onClick={run}><Icon size={14} />{label}</button>

  return <div ref={root} className="ink-flow" onBlur={event => { if (!root.current?.contains(event.relatedTarget as Node)) { settle(); open.current = { base: '', draft: '' }; select(undefined); link(false) } }}>
    <div className="ink-flow-view"><div className="ink-flow-picture" style={{ '--wide': (picture?.wide ?? 0) + 'px' } as CSSProperties}>
      {children}
      {picture && flow.nodes.map(node => { const spot = picture.nodes.get(node.id); return spot && <button type="button" key={node.id} className="ink-flow-spot" style={pin(spot)}
        aria-label={node.label || '空白步骤'} aria-pressed={!!at && 'step' in at && at.step === node.id} data-linking={linking || undefined}
        onMouseDown={event => event.preventDefault()} onClick={() => pick(node.id)} /> })}
      {picture && flow.edges.map((edge, index) => { const spot = edge.label ? picture.arrows.get(arrowName(flow, index)) : undefined; return spot && <button type="button" key={'arrow' + index} className="ink-flow-spot" style={pin(spot)}
        aria-label={'条件：' + edge.label} onMouseDown={event => event.preventDefault()} onClick={() => { settle(); go({ arrow: index }) }} /> })}
      {at && <input ref={field} className="ink-flow-field" aria-label={'step' in at ? '步骤' : '条件'} placeholder={'step' in at ? '写这一步' : '什么情况下走这条'} maxLength={80} value={draft}
        style={where ? { left: (where.left + where.width / 2) * 100 + '%', top: (where.top + where.height / 2) * 100 + '%', width: `max(150px, ${where.width * 100}%)` } : { left: '50%', top: '50%', width: 150 }}
        onChange={event => { type(event.target.value); open.current.draft = event.target.value }} onKeyDown={key} onBlur={commit} />}
    </div></div>
    <div className="ink-flow-bar" role="toolbar" aria-label="流程图">
      {linking ? <span role="status">点要连到的步骤，按 Esc 取消</span>
        : node ? <>
          {tool('下一步', Plus, () => next(node.id))}
          {tool('判断', Diamond, () => { commit(); const now = current(); if (now) write(changeStep(now, node.id, isDecision(node) ? { open: '[', close: ']' } : { open: '{', close: '}' })); field.current?.focus() }, isDecision(node))}
          {incoming >= 0 && tool('条件', Tag, () => { commit(); go({ arrow: incoming }) })}
          {flow.nodes.length > 1 && tool('连到', Spline, () => { commit(); link(true) })}
          {tool('删除', Trash2, () => drop(node.id))}
        </> : <span>{at ? '回车保存' : '点一个步骤来改'}</span>}
      <i />
      {tool(across ? '改为竖排' : '改为横排', across ? ArrowDownFromLine : ArrowRightFromLine, () => { commit(); const now = current(); if (now) write({ ...now, direction: across ? 'TD' : 'LR' }) })}
    </div>
  </div>
}
