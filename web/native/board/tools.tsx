import { Rows } from '../../shell/Wait'
import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import Cursor from 'kubai-icons-react/line/icons/cursor'
import Hand from 'kubai-icons-react/line/icons/hand'
import Pencil from 'kubai-icons-react/line/icons/pencil'
import Text from 'kubai-icons-react/line/icons/type'
import StickyNote from 'kubai-icons-react/line/icons/sticky-note'
import Square from 'kubai-icons-react/line/icons/square'
import Circle from 'kubai-icons-react/line/icons/circle'
import Arrow from 'kubai-icons-react/line/icons/arrow-up-right'
import Eraser from 'kubai-icons-react/line/icons/eraser'
import Diamond from 'kubai-icons-react/line/icons/diamond'
import Triangle from 'kubai-icons-react/line/icons/triangle'
import Hexagon from 'kubai-icons-react/line/icons/hexagon'
import Star from 'kubai-icons-react/line/icons/star'
import Cloud from 'kubai-icons-react/line/icons/cloud'
import Frame from 'kubai-icons-react/line/icons/frame'
import Line from 'kubai-icons-react/line/icons/minus'
import Laser from 'kubai-icons-react/line/icons/sparkle'
import Smile from 'kubai-icons-react/line/icons/smile'
import Shapes from 'kubai-icons-react/line/icons/shapes'
import { Image } from 'lucide-react'
import type { BoardShape } from '../model'
import { Tool } from '../toolbar'

export type Mode = 'select' | 'hand' | 'erase' | 'laser' | Exclude<BoardShape['type'], 'icon' | 'image'>
type Item = readonly [Mode, typeof Cursor, string, string]

const first: Item[] = [
  ['select', Cursor, '选择', 'V'], ['hand', Hand, '平移', 'H'], ['pen', Pencil, '画笔', 'P'], ['erase', Eraser, '橡皮擦', 'E'],
]
const second: Item[] = [
  ['arrow', Arrow, '连线', 'A'], ['text', Text, '文字', 'T'], ['note', StickyNote, '便签', 'N'], ['rect', Square, '矩形', 'R'],
]
const ellipse: Item = ['ellipse', Circle, '椭圆', 'O']
const rest: Item[] = [
  ['diamond', Diamond, '菱形', ''], ['triangle', Triangle, '三角形', ''], ['hexagon', Hexagon, '六边形', ''],
  ['star', Star, '星形', ''], ['cloud', Cloud, '云朵', ''], ['line', Line, '直线', 'L'], ['frame', Frame, '画框', 'F'],
  ['laser', Laser, '激光笔', 'K'],
]
const all = [...first, ...second, ellipse, ...rest]

export function toolFor(key: string): Mode | undefined {
  if (key === 'd') return 'pen'
  return all.find(item => item[3].toLowerCase() === key && key)?.[0]
}

export function Toolbar({ mode, compact, choose, popover, open, picture }: {
  mode: Mode; compact: boolean; choose: (mode: Mode) => void
  popover?: 'shapes' | 'icons'; open: (name?: 'shapes' | 'icons') => void
  /** Ask the system for a picture file. */
  picture: () => void
}) {
  const button = ([key, icon, label, shortcut]: Item) => <Tool key={key} icon={icon} shortcut={shortcut || undefined}
    label={label} active={mode === key} onClick={() => choose(key)} />
  const extra = compact ? [ellipse, ...rest] : rest
  const active = extra.find(item => item[0] === mode)
  return <>
    {first.map(button)}
    <i />
    {second.map(button)}
    {!compact && <>{button(ellipse)}
      <Tool icon={Image} label="图片" onClick={picture} />
      <Tool icon={Smile} label="图标" shortcut="I" active={popover === 'icons'} onClick={() => open(popover === 'icons' ? undefined : 'icons')} />
    </>}
    <Tool icon={active?.[1] ?? Shapes} label="更多图形" active={!!active || popover === 'shapes'}
      onClick={() => open(popover === 'shapes' ? undefined : 'shapes')} />
  </>
}

export function ShapeMenu({ mode, compact, choose, icons, picture }: {
  mode: Mode; compact: boolean; choose: (mode: Mode) => void; icons: () => void; picture: () => void
}) {
  const items = compact ? [ellipse, ...rest] : rest
  // The list takes the keyboard without ringing any one shape, so Tab starts inside it.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => list.current?.focus({ preventScroll: true }), [])
  return <div ref={list} tabIndex={-1} className="ink-popover ink-shapes" role="group" aria-label="更多图形列表">
    {items.map(([key, Icon, label, shortcut]) => <button key={key} type="button" aria-pressed={mode === key}
      title={shortcut ? label + ' · ' + shortcut : label} onClick={() => choose(key)}><Icon size={20} trigger="parent" /><span>{label}</span></button>)}
    {compact && <button type="button" onClick={icons}><Smile size={20} trigger="parent" /><span>图标</span></button>}
    {compact && <button type="button" onClick={picture}><Image size={20} strokeWidth={1.75} /><span>图片</span></button>}
  </div>
}

const Library = lazy(() => import('./IconLibrary'))
export function IconPicker({ insert }: { insert: (name: string) => void }) {
  const [query, search] = useState('')
  return <div className="ink-popover ink-icons" role="group" aria-label="图标库">
    <input type="search" aria-label="搜索图标" placeholder="搜索图标，如 火箭、数据" value={query} autoFocus
      onChange={e => search(e.target.value)} />
    <Suspense fallback={<Rows label="正在打开图标库" shape="tiles" count={24} style={{ '--tile': '36px', '--tall': '36px' } as CSSProperties} />}><Library query={query} insert={insert} /></Suspense>
  </div>
}
