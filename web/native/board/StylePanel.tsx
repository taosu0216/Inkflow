import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Ellipsis, MessageSquareText } from 'lucide-react'
import Trash from 'kubai-icons-react/line/icons/trash'
import Left from 'kubai-icons-react/line/icons/align-left'
import Center from 'kubai-icons-react/line/icons/align-center'
import Right from 'kubai-icons-react/line/icons/align-right'
import type { BoardShape } from '../model'
import type { Arrange, Layer } from '../geometry'
import { palette, sameColor, type Styles } from '../shapes'

const mini = (children: ReactNode) => <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor"
  strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
const box = 'M4.5 4.5h11v11h-11z'

const options = {
  fill: [['none', '不填充', mini(<path d={box} />)],
    ['semi', '浅色填充', mini(<path d={box} fill="currentColor" fillOpacity=".18" />)],
    ['solid', '实色填充', mini(<path d={box} fill="currentColor" fillOpacity=".62" />)]],
  stroke: [['draw', '手绘线', mini(<path d="M3 11.5c2.4-4.6 4.2-4.4 5.2-1.6s2.5 3.6 4 .9 2.6-3.2 4.8-1.4" />)],
    ['solid', '实线', mini(<path d="M3 10h14" />)],
    ['dashed', '虚线', mini(<path d="M3 10h14" strokeDasharray="3.4 3.4" />)],
    ['dotted', '点线', mini(<path d="M3 10h14" strokeDasharray=".1 3.4" strokeWidth="2.2" />)]],
  size: [['s', '小号', 'S'], ['m', '中号', 'M'], ['l', '大号', 'L'], ['xl', '特大号', 'XL']],
  font: [['sans', '黑体', <span style={{ fontFamily: 'var(--ui)' }}>文</span>],
    ['hand', '手写体', <span style={{ fontFamily: '"Kaiti SC", STKaiti, KaiTi, cursive' }}>文</span>],
    ['serif', '宋体', <span style={{ fontFamily: '"Songti SC", "Noto Serif CJK SC", SimSun, serif' }}>文</span>],
    ['mono', '等宽体', <span style={{ fontFamily: 'var(--mono)' }}>01</span>]],
  align: [['left', '文字靠左', <Left size={17} trigger="parent" />], ['center', '文字居中', <Center size={17} trigger="parent" />],
    ['right', '文字靠右', <Right size={17} trigger="parent" />]],
  heads: [['none', '无箭头', mini(<path d="M3 10h14" />)], ['end', '单箭头', mini(<path d="M3 10h13M12 6l4 4-4 4" />)],
    ['both', '双箭头', mini(<path d="M4 10h12M12.5 6l4 4-4 4M7.5 6l-4 4 4 4" />)]],
} as const
type Option = keyof typeof options
const titles: Record<Option, string> = { fill: '填充', stroke: '线条', size: '字号', font: '字体', align: '文字对齐', heads: '箭头' }

const line = (at: string, bars: string) => mini(<><path d={at} strokeWidth="1.4" /><path d={bars} strokeWidth="3" strokeLinecap="butt" /></>)
const arranges: [Arrange, string, ReactNode][] = [
  ['left', '左对齐', line('M3.5 3v14', 'M5.5 7h10M5.5 13h6')], ['center', '水平居中', line('M10 3v14', 'M4.5 7h11M7 13h6')],
  ['right', '右对齐', line('M16.5 3v14', 'M4.5 7h10M8.5 13h6')], ['top', '顶部对齐', line('M3 3.5h14', 'M7 5.5v10M13 5.5v6')],
  ['middle', '垂直居中', line('M3 10h14', 'M7 4.5v11M13 7v6')], ['bottom', '底部对齐', line('M3 16.5h14', 'M7 4.5v10M13 8.5v6')],
  ['across', '水平等距', line('M3 3v14M17 3v14', 'M10 6v8')], ['down', '垂直等距', line('M3 3h14M3 17h14', 'M6 10h8')],
]
const layers: [Layer, string, ReactNode][] = [
  ['back', '移到最底层', mini(<path d="M10 4v8M6.5 8.5 10 12l3.5-3.5M4 16h12" />)],
  ['backward', '下移一层', mini(<path d="M10 5v10M6 11l4 4 4-4" />)],
  ['forward', '上移一层', mini(<path d="M10 15V5M6 9l4-4 4 4" />)],
  ['front', '移到最顶层', mini(<path d="M10 16V8M6.5 11.5 10 8l3.5 3.5M4 4h12" />)],
]

/** The selection with its handles, in canvas pixels. */
export type Around = { x1: number; y1: number; x2: number; y2: number }
/** The part of the canvas that the header and the tools leave free. */
export type Limits = { width: number; height: number; top: number; bottom: number }

export type StyleProps = {
  selected: BoardShape[]
  color: string
  colorable: boolean
  styles: Styles
  fields: (keyof BoardShape)[]
  /** A phone keeps the bar above its tools instead of beside the drawing. */
  compact: boolean
  around?: Around
  limits: Limits
  editable: boolean
  recolor: (color: string) => void
  restyle: (patch: Styles) => void
  edit: () => void
  duplicate: () => void
  remove: () => void
  comment?: () => void
  align: (how: Arrange) => void
  layer: (to: Layer) => void
  group?: () => void
  ungroup?: () => void
  leave: () => void
}

type Panel = 'color' | 'size' | 'align' | 'more'
const gap = 8
const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))

function Choices({ name, styles, restyle }: { name: Option } & Pick<StyleProps, 'styles' | 'restyle'>) {
  return <div className="ink-choices" role="group" aria-label={titles[name]}>
    {options[name].map(([value, label, face]) => <button key={value} type="button" aria-label={label} title={titles[name] + ' · ' + label}
      aria-pressed={styles[name] === value} onClick={() => restyle({ [name]: value })}>{face}</button>)}
  </div>
}

function Opacity({ styles, restyle }: Pick<StyleProps, 'styles' | 'restyle'>) {
  const value = Math.round((styles.opacity ?? 1) * 100)
  return <label className="ink-opacity" title="不透明度"><input type="range" aria-label="不透明度" min={10} max={100} step={10} value={value}
    onChange={e => restyle({ opacity: Number(e.target.value) / 100 })} /><span>{value}%</span></label>
}

// Buttons leave focus on the canvas, so its shortcuts still work after a click here.
const keepFocus = (e: MouseEvent) => { if (!(e.target as Element).closest('input')) e.preventDefault() }

/** One row beside what it changes, with the rest a click away. */
export function StyleBar(props: StyleProps) {
  const { selected, color, colorable, styles, fields, compact, around, limits, editable, recolor, restyle, duplicate, remove, comment } = props
  const [open, show] = useState<Panel>()
  const [at, place] = useState<{ left: number; top: number }>()
  const [sheet, fit] = useState<{ left: number; up: boolean }>()
  const bar = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const several = selected.length > 1
  const arranging = several && selected.filter(s => s.type !== 'arrow' && s.type !== 'line').length > 1

  // Above the selection, else below it, else along the bottom. Measured, because the buttons vary with the shape.
  useLayoutEffect(() => {
    const node = bar.current!
    const w = node.offsetWidth, h = node.offsetHeight
    if (!compact) {
      const above = around ? around.y1 - h - gap : 0, below = around ? around.y2 + gap : 0
      const top = !around ? limits.bottom - h : above >= limits.top ? above : below + h <= limits.bottom ? below : limits.bottom - h
      const left = within((around ? (around.x1 + around.x2) / 2 : limits.width / 2) - w / 2, gap, limits.width - w - gap)
      if (at?.left !== left || at.top !== top) place({ left, top })
    }
    const list = panel.current
    if (!list || compact || !at) return
    // The panel opens away from the selection, so what is being changed stays in sight.
    const roomUp = at.top - gap - list.offsetHeight >= limits.top, roomDown = at.top + h + gap + list.offsetHeight <= limits.height - gap
    const up = !around || at.top < around.y1 ? roomUp || !roomDown : !roomDown && roomUp
    const wide = list.offsetWidth
    let x = within(at.left + w / 2 - wide / 2, gap, limits.width - wide - gap)
    // With no room on the far side the panel has to come back past the selection, so it goes beside it.
    if (around && !up && at.top < around.y1) {
      const beside = [around.x1 - wide - gap, around.x2 + gap].find(side => side >= gap && side + wide <= limits.width - gap)
      x = beside ?? x
    }
    const left = x - at.left
    if (sheet?.left !== left || sheet.up !== up) fit({ left, up })
  })

  function key(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    if (!open) return props.leave()
    show(undefined)
    trigger.current?.focus()
  }
  const opener = (name: Panel, label: string, face: ReactNode) => <button type="button" className="ink-tool" aria-label={label} title={label}
    aria-expanded={open === name} onClick={e => { trigger.current = e.currentTarget; fit(undefined); show(open === name ? undefined : name) }}>{face}</button>

  const has = (name: keyof BoardShape) => fields.includes(name)
  const textAlign = has('align') && <Choices name="align" styles={styles} restyle={restyle} />
  const Align = styles.align === 'center' ? Center : styles.align === 'right' ? Right : Left
  const swatches = <div className="ink-colors">{palette.map(([label, hex]) => <button key={hex} type="button" aria-label={label} title={label}
    aria-pressed={sameColor(color, hex)} className="ink-swatch" onClick={() => recolor(hex)}><span style={{ backgroundColor: hex }} /></button>)}</div>

  const content = open === 'color' ? <>{swatches}<Opacity styles={styles} restyle={restyle} /></>
    : open === 'size' ? <Choices name="size" styles={styles} restyle={restyle} />
    : open === 'align' ? arranging ? <div className="ink-choices" role="group" aria-label="对齐和分布">
      {arranges.filter(([how]) => selected.length > 2 || (how !== 'across' && how !== 'down')).map(([how, label, face]) =>
        <button key={how} type="button" aria-label={label} title={label} onClick={() => props.align(how)}>{face}</button>)}
    </div> : textAlign
    : open === 'more' ? <>
      {arranging && textAlign}
      {(['fill', 'stroke', 'heads', 'font'] as const).map(name => has(name) && <Choices key={name} name={name} styles={styles} restyle={restyle} />)}
      {!colorable && <Opacity styles={styles} restyle={restyle} />}
      {selected.length > 0 && <>
        <div className="ink-choices" role="group" aria-label="层级">
          {layers.map(([to, label, face]) => <button key={to} type="button" aria-label={label} title={label} onClick={() => props.layer(to)}>{face}</button>)}
        </div>
        <div className="ink-choices is-words">
          {editable && <button type="button" title="编辑文字 · Enter" onClick={props.edit}>编辑文字</button>}
          <button type="button" title="复制一份 · ⌘ / Ctrl D" onClick={duplicate}>复制一份</button>
          {props.group && <button type="button" title="组合 · ⌘ / Ctrl G" onClick={props.group}>组合</button>}
          {props.ungroup && <button type="button" title="取消组合 · ⌘ / Ctrl ⇧ G" onClick={props.ungroup}>取消组合</button>}
        </div>
      </>}
    </> : null

  return <div ref={bar} className={'ink-shape-bar' + (compact ? ' ink-palette' : '')} onMouseDown={keepFocus} onKeyDown={key}
    style={compact ? undefined : at ? { left: at.left, top: at.top } : { left: 0, top: 0, visibility: 'hidden' }}>
    <div className="ink-shape-strip" role="toolbar" aria-label="样式和操作">
      {colorable && opener('color', '颜色', <span className="ink-dot" style={{ background: color || 'conic-gradient(#d25d54, #ca871c, #1d876b, #387cce, #8664ca, #d25d54)' }} />)}
      {has('size') && opener('size', '字号', <b>{styles.size?.toUpperCase() ?? (several ? '字' : 'M')}</b>)}
      {arranging ? opener('align', '对齐和分布', line('M3.5 3v14', 'M5.5 7h10M5.5 13h6')) : has('align') && opener('align', '文字对齐', <Align size={17} trigger="parent" />)}
      {comment && <button type="button" className="ink-tool" aria-label="评论这个图形" title="评论" onClick={comment}><MessageSquareText size={16} /></button>}
      {selected.length > 0 && <button type="button" className="ink-tool" aria-label="删除" title="删除 · Delete" onClick={remove}><Trash size={17} trigger="parent" /></button>}
      {opener('more', '更多', <Ellipsis size={18} strokeWidth={1.75} />)}
    </div>
    {content && <div ref={panel} className={'ink-shape-panel' + (sheet?.up === false ? ' is-down' : '')} role="group"
      aria-label={open === 'color' ? '颜色' : open === 'size' ? '字号' : open === 'align' ? '对齐' : '更多'}
      style={compact ? undefined : sheet ? { left: sheet.left } : { left: 0, visibility: 'hidden' }}>{content}</div>}
  </div>
}
