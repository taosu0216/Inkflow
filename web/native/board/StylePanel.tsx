import { useState, type MouseEvent, type ReactNode } from 'react'
import Text from 'kubai-icons-react/line/icons/type'
import Copy from 'kubai-icons-react/line/icons/copy'
import Trash from 'kubai-icons-react/line/icons/trash'
import Sliders from 'kubai-icons-react/line/icons/sliders'
import Left from 'kubai-icons-react/line/icons/align-left'
import Center from 'kubai-icons-react/line/icons/align-center'
import Right from 'kubai-icons-react/line/icons/align-right'
import type { BoardShape } from '../model'
import type { Arrange, Layer } from '../geometry'
import { core, palette, sameColor, type Styles } from '../shapes'
import { Tool } from '../toolbar'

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
const titles = { fill: '填充', stroke: '线条', size: '粗细和字号', font: '字体', align: '文字对齐', heads: '箭头' }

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

export type StyleProps = {
  selected: BoardShape[]
  color: string
  styles: Styles
  fields: (keyof BoardShape)[]
  compact: boolean
  editable: boolean
  recolor: (color: string) => void
  restyle: (patch: Styles) => void
  edit: () => void
  duplicate: () => void
  remove: () => void
  align: (how: Arrange) => void
  layer: (to: Layer) => void
  group?: () => void
  ungroup?: () => void
}

function Swatch({ item: [label, hex], chosen, pick }: { item: string[]; chosen: string; pick: (color: string) => void }) {
  return <button type="button" aria-label={label} title={label} aria-pressed={sameColor(chosen, hex)} className="ink-swatch"
    onClick={() => pick(hex)}><span style={{ backgroundColor: hex }} /></button>
}

function Choices({ styles, fields, restyle }: Pick<StyleProps, 'styles' | 'fields' | 'restyle'>) {
  return <>{(Object.keys(options) as (keyof typeof options)[]).filter(name => fields.includes(name)).map(name =>
    <div key={name} className="ink-choices" role="group" aria-label={titles[name]}>
      {options[name].map(([value, label, face]) => <button key={value} type="button" aria-label={label} title={titles[name] + ' · ' + label}
        aria-pressed={styles[name] === value}
        onClick={() => restyle({ [name]: value })}>{face}</button>)}
    </div>)}</>
}

function Opacity({ styles, restyle }: Pick<StyleProps, 'styles' | 'restyle'>) {
  const value = Math.round((styles.opacity ?? 1) * 100)
  return <label className="ink-opacity" title="不透明度"><input type="range" aria-label="不透明度" min={10} max={100} step={10} value={value}
    onChange={e => restyle({ opacity: Number(e.target.value) / 100 })} /><span>{value}%</span></label>
}

function Actions({ selected, align, layer, group, ungroup }: StyleProps) {
  if (!selected.length) return null
  return <>
    <div className="ink-choices" role="group" aria-label="层级">
      {layers.map(([to, label, face]) => <button key={to} type="button" aria-label={label} title={label} onClick={() => layer(to)}>{face}</button>)}
    </div>
    {selected.length > 1 && <div className="ink-choices is-arrange" role="group" aria-label="对齐和分布">
      {arranges.filter(([how]) => selected.length > 2 || (how !== 'across' && how !== 'down')).map(([how, label, face]) =>
        <button key={how} type="button" aria-label={label} title={label} onClick={() => align(how)}>{face}</button>)}
    </div>}
    {(group || ungroup) && <div className="ink-choices is-words">
      {group && <button type="button" title="组合 · ⌘ / Ctrl G" onClick={group}>组合</button>}
      {ungroup && <button type="button" title="取消组合 · ⌘ / Ctrl ⇧ G" onClick={ungroup}>取消组合</button>}
    </div>}
  </>
}

// Buttons leave focus on the canvas, so its shortcuts still work after a click here.
const keepFocus = (e: MouseEvent) => { if (!(e.target as Element).closest('input')) e.preventDefault() }

export function StylePanel(props: StyleProps) {
  const { selected, color, compact, editable, recolor, edit, duplicate, remove } = props
  const [open, show] = useState(false)
  const actions = selected.length > 0 && <>
    {editable && <Tool icon={Text} label="编辑文字" shortcut="Enter" onClick={edit} />}
    <Tool icon={Copy} label="复制一份" shortcut="⌘ / Ctrl D" onClick={duplicate} />
    <Tool icon={Trash} label="删除" shortcut="Delete" onClick={remove} />
  </>
  if (!compact) return <div onMouseDown={keepFocus} className="ink-style" role="toolbar" aria-label="颜色和操作" aria-orientation="vertical">
    <div className="ink-colors">{palette.map(item => <Swatch key={item[1]} item={item} chosen={color} pick={recolor} />)}</div>
    <Opacity {...props} />
    <Choices {...props} />
    <Actions {...props} />
    {actions && <div className="ink-actions">{actions}</div>}
  </div>
  return <>
    {open && <div onMouseDown={keepFocus} className="ink-style ink-sheet" role="group" aria-label="更多样式和排列">
      <div className="ink-colors">{palette.filter(item => !core.includes(item)).map(item => <Swatch key={item[1]} item={item} chosen={color} pick={recolor} />)}</div>
      <Opacity {...props} />
      <Choices {...props} />
      <Actions {...props} />
    </div>}
    <div onMouseDown={keepFocus} className="ink-palette ink-tools" role="toolbar" aria-label="颜色和操作">
      {core.map(item => <Swatch key={item[1]} item={item} chosen={color} pick={recolor} />)}
      <Tool icon={Sliders} label="更多样式" active={open} onClick={() => show(!open)} />
      {actions}
    </div>
  </>
}
