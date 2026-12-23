import { Busy } from '../shell/Wait'
import { useRef, useState, type ReactNode } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowRight, CornerLeftUp, ImagePlus, SquareDashed, X } from 'lucide-react'
import { shadows } from '../../src/edit'
import { tint } from '../native/mark'
import { ColorField, Matrix, Num, Segmented } from './fields'
import { nameOf } from './names'
import type { Detail, Tokens } from './reports'
import { current, type Item } from './trials'

/** The values to set on one element, given what the page says about it and what has been tried on it. */
export type Styles = (detail: Detail, item: Item) => Record<string, string>
export type PanelProps = {
  /** Everything picked, the last one first in line for the values shown. */
  details: Detail[]
  items: (Item | undefined)[]
  tokens?: Tokens
  set: (tag: string, styles: Styles) => void
  reset: (properties: string[]) => void
  /** Ends the gesture in hand. */
  settle: () => void
  all: (value: boolean) => void
  parent: () => void
  close: () => void
  /** Puts another picture in this one's place. Missing where that cannot be done. */
  swap?: (file: File) => void
  swapping: boolean
}

const sides = ['top', 'right', 'bottom', 'left'] as const
const edges = ['上', '右', '下', '左']
const padding = sides.map(side => 'padding-' + side), margin = sides.map(side => 'margin-' + side)
const sizes = ['width', 'height', 'display', 'max-width', 'max-height', 'min-width', 'min-height', 'flex-grow', 'flex-shrink', 'flex-basis']

/** A width or height set by hand also lifts whatever of the page's own would overrule it. */
export function measure(axis: 'width' | 'height', value: number | string, detail: Detail) {
  const styles: Record<string, string> = { [axis]: typeof value === 'number' ? value + 'px' : value }
  if (typeof value !== 'number') return styles
  const { style, parent } = detail
  if (style.display === 'inline') styles.display = 'inline-block'
  const most = style['max-' + axis] ?? '', least = parseFloat(style['min-' + axis] ?? '')
  if (most.endsWith('px') && parseFloat(most) < value) styles['max-' + axis] = 'none'
  if (least > value) styles['min-' + axis] = '0px'
  if (parent.display.includes('flex') && parent.direction.startsWith('row') === (axis === 'width'))
    Object.assign(styles, { 'flex-grow': '0', 'flex-shrink': '0', 'flex-basis': 'auto' })
  return styles
}

export default function Panel({ details, items, tokens, set, reset, settle, all, parent, close, swap, swapping }: PanelProps) {
  const first = details[0]!
  const file = useRef<HTMLInputElement>(null)
  const [open, expand] = useState<Record<string, boolean>>({})
  const value = (property: string) => current(property, first)
  const number = (property: string) => String(parseFloat(value(property)) || 0)
  const mixed = (...properties: string[]) => properties.some(property => details.some(detail => current(property, detail) !== value(property)))
  const style = (tag: string, property: string, next: string) => set(tag + property, () => ({ [property]: next }))
  const picked = (tag: string, property: string, next: string) => { settle(); style(tag, property, next) }
  const every = (test: (detail: Detail) => boolean) => details.every(test)

  const row = (label: string, properties: string[], children: ReactNode, className?: string) => {
    const touched = items.flatMap(item => properties.flatMap(property => item?.css[property] ?? []))
    // Someone else's change shows whose it is, in their color.
    const other = touched.find(change => !change.mine)?.by
    const hint = other ? other + ' 改过' + label + '，点一下还原' : '还原' + label
    return <div className={'if-edit-row' + (className ? ' ' + className : '')}>
      <span>{label}{touched.length > 0 && <button type="button" className={'if-edit-dot' + (other ? ' is-other' : '')} aria-label={hint} title={hint}
        style={other ? { background: tint(other) } : undefined} onClick={() => { settle(); reset(properties) }}>{other && Array.from(other)[0]}</button>}</span>
      {children}
    </div>
  }
  const num = (property: string, label: string, mark: ReactNode, options: { suffix?: string; step?: number; min?: number; max?: number; used?: number[] } = {}) => {
    const { suffix = 'px', ...rest } = options
    return <Num label={label} mark={mark} value={property === 'line-height' && value(property) === 'normal' ? '自动' : number(property)} mixed={mixed(property)} {...rest}
      start={settle} change={next => style('num', property, next + suffix)} />
  }
  const colour = (property: string, label: string, extra?: (detail: Detail) => Record<string, string>) => <ColorField label={label} value={value(property)} mixed={mixed(property)}
    palette={tokens?.colors ?? []} start={settle} change={next => set('colour' + property, detail => ({ [property]: next, ...extra?.(detail) }))} />

  // Two numbers for left-right and top-bottom, or all four.
  const space = (label: string, base: 'padding' | 'margin') => {
    const properties = base === 'padding' ? padding : margin, min = base === 'padding' ? 0 : -999
    const pair = (name: string, mark: string, a: string, b: string) => {
      const values = [number(base + '-' + a), number(base + '-' + b)]
      return <Num label={name} mark={mark} min={min} used={tokens?.spaces} value={values[0] === values[1] ? values[0]! : values.join(', ')}
        mixed={mixed(base + '-' + a, base + '-' + b)} start={settle}
        change={next => set('num' + base + a, () => ({ [base + '-' + a]: next + 'px', [base + '-' + b]: next + 'px' }))} />
    }
    return <>
      {row(label, properties, <>
        {pair(label + '左右', '↔', 'left', 'right')}{pair(label + '上下', '↕', 'top', 'bottom')}
        <button type="button" className="if-edit-more" aria-label={label + '分四边'} title="分四边" aria-expanded={!!open[base]}
          onClick={() => expand({ ...open, [base]: !open[base] })}><SquareDashed size={14} /></button>
      </>, 'has-more')}
      {open[base] && row('', [], <>
        {sides.map((side, i) => <div key={side}>{num(base + '-' + side, label + '的' + edges[i] + '边', edges[i], { min, used: tokens?.spaces })}</div>)}
      </>, 'is-four')}
    </>
  }

  const text = every(detail => detail.text)
  const svg = !every(detail => !detail.svg)
  const picture = !every(detail => !['img', 'video', 'canvas', 'svg', 'picture', 'iframe', 'input'].includes(detail.tag))
  const display = first.style.display ?? '', flex = display.includes('flex'), grid = display.includes('grid')
  const column = flex && value('flex-direction').startsWith('column')
  const main = flex ? 'justify-content' : 'justify-items'
  const spot = (at: string) => /center/.test(at) ? 1 : /end|right|bottom/.test(at) ? 2 : 0
  const along = [spot(value(main)), spot(value('align-items'))]
  const at = column ? [along[1]!, along[0]!] : along
  const spots = flex ? ['flex-start', 'center', 'flex-end'] : ['start', 'center', 'end']
  const moved = items.some(item => item?.css.translate)
  const shift = (axis: 0 | 1) => value('translate') === 'none' ? '0' : String(parseFloat(value('translate').split(' ')[axis]!) || 0)

  return <>
    <header className="if-edit-head">
      <h2>{details.length > 1 ? details.length + ' 个元素' : nameOf(first)}</h2>
      <span>{details.length > 1 ? '' : first.words}</span>
      <button type="button" className="if-icon" aria-label="选上一层" title="选上一层 ⇧↵" onClick={parent}><CornerLeftUp size={15} /></button>
      <button type="button" className="if-icon" aria-label="取消选择" title="取消选择 Esc" onClick={close}><X size={16} /></button>
    </header>
    {details.length === 1 && first.alike > 1 && <div className="if-edit-group">
      <Segmented label="改哪些" value={items[0]?.all ? 'all' : 'one'} change={next => { settle(); all(next === 'all') }}
        options={[{ value: 'one', name: '只改这个' }, { value: 'all', name: first.alike + ' 个一起改' }]} />
    </div>}
    {swap && <div className="if-edit-group">
      {row('图片', ['src'], <>
        <button type="button" className="if-edit-swap" disabled={swapping} onClick={() => file.current!.click()}><Busy on={!!swapping}><ImagePlus size={14} />换图片</Busy></button>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
          onChange={event => { const [picked] = event.target.files ?? []; event.target.value = ''; if (picked) swap(picked) }} />
      </>)}
    </div>}
    {(text || svg) && <div className="if-edit-group">
      {text && <>
        {row('文字', ['font-size', 'font-weight'], <>
          {num('font-size', '字号', '字', { min: 1, max: 400, used: tokens?.sizes })}
          {num('font-weight', '粗细', '粗', { suffix: '', step: 100, min: 100, max: 900 })}
        </>)}
        {row('行距', ['line-height', 'letter-spacing'], <>
          {num('line-height', '行距（字号的几倍）', '行', { suffix: '', step: 0.05, min: 0.5, max: 5 })}
          {num('letter-spacing', '字距（字号的几倍）', '距', { suffix: 'em', step: 0.005, min: -0.3, max: 2 })}
        </>)}
        {row('对齐', ['text-align'], <Segmented label="文字对齐" value={mixed('text-align') ? '' : value('text-align')} change={next => picked('', 'text-align', next)}
          options={[{ value: 'left', name: '左对齐', icon: <AlignLeft size={15} /> }, { value: 'center', name: '居中', icon: <AlignCenter size={15} /> }, { value: 'right', name: '右对齐', icon: <AlignRight size={15} /> }]} />)}
      </>}
      {row('颜色', ['color'], colour('color', text ? '文字颜色' : '图标颜色'))}
    </div>}
    <div className="if-edit-group">
      {row('尺寸', sizes, <>
        <Num label="宽（数字、百分比或 auto）" mark="宽" min={0} free value={String(Math.round(Number(number('width'))))} mixed={mixed('width')} start={settle} change={next => set('numwidth', detail => measure('width', next, detail))} />
        <Num label="高（数字、百分比或 auto）" mark="高" min={0} free value={String(Math.round(Number(number('height'))))} mixed={mixed('height')} start={settle} change={next => set('numheight', detail => measure('height', next, detail))} />
      </>)}
      {moved && row('位置', ['translate'], <>
        {([0, 1] as const).map(axis => <Num key={axis} label={axis ? '上下挪动' : '左右挪动'} mark={axis ? '↕' : '↔'} value={shift(axis)} start={settle}
          change={next => set('numtranslate' + axis, () => ({ translate: (axis ? shift(0) : next) + 'px ' + (axis ? next : shift(1)) + 'px' }))} />)}
      </>)}
    </div>
    <div className="if-edit-group">
      {!svg && !picture && space('内边距', 'padding')}
      {space('外边距', 'margin')}
    </div>
    {(flex || grid) && details.length === 1 && first.kids > 0 && <div className="if-edit-group">
      {flex && row('方向', ['flex-direction'], <Segmented label="排列方向" value={column ? 'column' : 'row'} change={next => picked('', 'flex-direction', next)}
        options={[{ value: 'row', name: '横着排', icon: <ArrowRight size={15} /> }, { value: 'column', name: '竖着排', icon: <ArrowDown size={15} /> }]} />)}
      {first.kids > 1 && row('间隔', ['row-gap', 'column-gap'], <Num label="里面元素之间的间隔" mark="隔" min={0} used={tokens?.spaces} value={number(column ? 'row-gap' : 'column-gap')}
        start={settle} change={next => set('numgap', () => ({ 'row-gap': next + 'px', 'column-gap': next + 'px' }))} />)}
      {row('靠齐', [main, 'align-items'], <Matrix x={at[0]!} y={at[1]!} change={(x, y) => {
        settle()
        set('matrix', () => column ? { 'justify-content': spots[y]!, 'align-items': spots[x]! } : { [main]: spots[x]!, 'align-items': spots[y]! })
      }} />, 'is-tall')}
    </div>}
    <div className="if-edit-group">
      {!svg && row('圆角', ['border-radius'], num('border-radius', '圆角', '角', { min: 0, used: tokens?.radii }))}
      {!svg && !picture && row('背景', ['background-color', 'background-image'],
        colour('background-color', '背景颜色', detail => (detail.style['background-image'] === 'image' ? { 'background-image': 'none' } : {}) as Record<string, string>))}
      {!svg && row('边框', ['border-color', 'border-width', 'border-style'], <>
        <ColorField label="边框颜色" value={parseFloat(value('border-width')) ? value('border-color') : 'transparent'} palette={tokens?.colors ?? []} start={settle}
          change={next => set('colourborder', detail => ({ 'border-color': next, ...!parseFloat(current('border-width', detail)) && { 'border-width': '1px', 'border-style': 'solid' } }))} />
        <Num label="边框粗细" mark="粗" min={0} max={99} value={number('border-width')} mixed={mixed('border-width')} start={settle}
          change={next => set('numborder', detail => ({ 'border-width': next + 'px', ...current('border-style', detail) === 'none' && { 'border-style': 'solid' } }))} />
      </>)}
      {!svg && row('阴影', ['box-shadow'], <Segmented label="阴影" value={mixed('box-shadow') ? '' : value('box-shadow')} change={next => picked('', 'box-shadow', next)}
        options={[{ value: 'none', name: '无' }, { value: shadows.small, name: '小' }, { value: shadows.medium, name: '中' }, { value: shadows.large, name: '大' }]} />)}
      {row('不透明度', ['opacity'], <Num label="不透明度（0 到 100）" mark="%" min={0} max={100} value={String(Math.round(Number(value('opacity')) * 100))}
        mixed={mixed('opacity')} start={settle} change={next => style('num', 'opacity', String(Number(next) / 100))} />)}
    </div>
  </>
}
