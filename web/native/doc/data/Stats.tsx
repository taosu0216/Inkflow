import { useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNodeViewProps } from '@tiptap/react'
import { ArrowDown, ArrowUp, Check, Ellipsis, Plus, Trash2 } from 'lucide-react'
import type { Stat, Stats } from '../../../../src/review'
import { action } from '../action'
import { DocumentContext } from '../blocks'
import { Broken, read, Shell } from '../review'
import { Menu, peerProps, TextCell, useGrid, usePlaces } from './cells'
import { justAdded, newId } from './fresh'
import { editBlock } from './merge'

const most = 12
const plain = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 })
const shown = (value: Stat['value']) => typeof value === 'number' ? plain.format(value) : value
/** What reads as a number is kept as one. 「约 3 天」 stays as written. */
const typed = (text: string): Stat['value'] => {
  const word = text.trim()
  return /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,4})?$/.test(word) && !/^-?0\d/.test(word) && word.length < 16 ? Number(word.replaceAll(',', '')) : text
}
const way = (change = '') => /^\s*[+↑]/.test(change) ? 'up' : /^\s*[-−–↓]/.test(change) ? 'down' : undefined
const news = ({ change, good }: Stat) => { const at = way(change); return at && good ? at === good ? 'good' : 'bad' : undefined }

/** Only the shape of the run. The numbers beside it say how much. */
function Trend({ values }: { values: number[] }) {
  const low = Math.min(...values), span = Math.max(...values) - low || 1
  const at = (value: number, index: number) => (index / (values.length - 1) * 100).toFixed(2) + ' ' + (22 - (value - low) / span * 20).toFixed(2)
  return <svg className="ink-stat-trend" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label={'走势：' + values.join('，')}><path d={'M' + values.map(at).join('L')} /></svg>
}
function Change({ item }: { item: Stat }) {
  const at = way(item.change), Icon = at === 'up' ? ArrowUp : ArrowDown
  return <span className="ink-stat-change" data-news={news(item)}>{at && <Icon size={13} strokeWidth={2.2} aria-label={at === 'up' ? '上升' : '下降'} />}{at ? item.change!.replace(/^\s*[+↑↓−–-]\s*/, '') : item.change}</span>
}

export function StatsNode(view: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const stats = useMemo(() => read<Stats>('stats', view.node.attrs.data), [view.node.attrs.data])
  if (!stats) return <Shell type="stats" view={view} label="数字卡片" plain><Broken /></Shell>
  if (editing) return <StatsEditor view={view} stats={stats} />
  return <Shell type="stats" view={view} label={stats.title ?? '数字卡片'} plain>
    {stats.title && <h4>{stats.title}</h4>}
    <dl className="ink-stats-grid">{stats.items.map(item => <div key={item.id}>
      <dt>{item.label}</dt>
      <dd className="ink-stat-value">{shown(item.value)}{item.unit && <small>{item.unit}</small>}</dd>
      {(item.change || item.note) && <dd className="ink-stat-foot">{item.change && <Change item={item} />}{item.note && <span>{item.note}</span>}</dd>}
      {item.trend && <dd><Trend values={item.trend} /></dd>}
    </div>)}</dl>
  </Shell>
}

function StatsEditor({ view, stats }: { view: ReactNodeViewProps; stats: Stats }) {
  const { editor, getPos, deleteNode } = view, { id, items } = stats
  const type = (edit: (stats: Stats) => Stats) => editBlock(editor, getPos()!, edit)
  const change = (edit: (stats: Stats) => Stats) => action(editor, () => type(edit))
  const now = () => read<Stats>('stats', editor.state.doc.nodeAt(getPos()!)!.attrs.data)!
  const put = (item: string, key: keyof Stat, value: unknown) => (now: Stats): Stats => ({ ...now, items: now.items.map(other => {
    if (other.id !== item) return other
    const next: Record<string, unknown> = { ...other, [key]: value }
    if (value === undefined) delete next[key]
    return next as Stat
  }) })
  const add = () => change(now => now.items.length >= most ? now : { ...now, items: [...now.items, { id: 'n' + newId(), label: '', value: '' }] })
  const remove = (item: string) => change(now => now.items.length === 1 ? now : { ...now, items: now.items.filter(other => other.id !== item) })
  const blank = (item: Stat) => !item.label && item.value === '' && !item.unit && !item.change && !item.note && !item.trend
  const grid = useGrid(editor, getPos, {
    rows: items.length, columns: 5, addRow: items.length < most ? add : undefined, removeRow: row => remove(now().items[row].id),
    emptyRow: row => blank(now().items[row]), emptyAll: () => !now().title && now().items.every(blank),
    removeBlock: () => action(editor, () => { deleteNode(); editor.commands.focus() }), enter: () => grid.go(0, 0),
  })
  const places = usePlaces(editor, id)
  useEffect(() => {
    if (!justAdded.delete(id)) return
    const timer = setTimeout(() => grid.go(0, 0))
    return () => clearTimeout(timer)
  }, [id])
  const optional = (item: Stat, key: 'unit' | 'change' | 'note') => (text: string) => type(put(item.id, key, text.trim() ? text : undefined))

  return <Shell type="stats" view={view} label={stats.title ?? '数字卡片'} plain>
    <div ref={grid.root} className="ink-data" onKeyDown={grid.onKeyDown} onFocus={places.onFocus} onBlur={places.onBlur}>
      <header data-quiet={!stats.title || undefined}><span className="ink-title" data-place="title" {...peerProps(places.peers.get('title'))}>
        <TextCell value={stats.title ?? ''} label="标题" placeholder="标题" max={120} data={{ 'data-title': '' }} commit={title => type(now => {
          const { title: _, ...rest } = now
          return title.trim() ? { ...rest, title } : rest
        })} /></span></header>
      <div className="ink-stats-grid">{items.map((item, row) => <div key={item.id} data-place={item.id} {...peerProps(places.peers.get(item.id))}>
        <span className="ink-stat-label"><TextCell value={item.label} label={'第 ' + (row + 1) + ' 个数字的名称'} placeholder="名称" max={60} data={{ 'data-r': row, 'data-c': 0 }} commit={label => type(put(item.id, 'label', label))} />
          <Menu label="这个数字的设置" className="ink-stat-more" face={<Ellipsis size={15} />}>{close => <Settings item={item} last={items.length === 1} close={close}
            set={(key, value) => change(put(item.id, key, value))} remove={() => { close(); remove(item.id) }} />}</Menu></span>
        <span className="ink-stat-value"><Fit text={shown(item.value) || '0'}><TextCell value={shown(item.value)} label={(item.label || '第 ' + (row + 1) + ' 个') + '的数值'} placeholder="0" max={30} data={{ 'data-r': row, 'data-c': 1 }} commit={text => type(put(item.id, 'value', typed(text)))} /></Fit>
          <small data-quiet={!item.unit || undefined}><TextCell value={item.unit ?? ''} label="单位" placeholder="单位" max={20} data={{ 'data-r': row, 'data-c': 2 }} commit={optional(item, 'unit')} /></small></span>
        <span className="ink-stat-foot" data-quiet={!item.change && !item.note || undefined}>
          <span className="ink-stat-change" data-news={news(item)}><Fit text={item.change || '+0%'}><TextCell value={item.change ?? ''} label="变化" placeholder="+0%" max={20} data={{ 'data-r': row, 'data-c': 3 }} commit={optional(item, 'change')} /></Fit></span>
          <TextCell value={item.note ?? ''} label="说明" placeholder="比上周" max={60} data={{ 'data-r': row, 'data-c': 4 }} commit={optional(item, 'note')} /></span>
        {item.trend && <Trend values={item.trend} />}
      </div>)}
      </div>
      {items.length < most && <button type="button" className="ink-stat-add" aria-label="添加一个数字" title="添加一个数字" onClick={() => { grid.then(items.length, 0); add() }}><Plus size={14} /></button>}
    </div>
  </Shell>
}

/** A field as wide as its words, so that the unit stands right after the number. */
function Fit({ text, children }: { text: string; children: React.ReactNode }) {
  return <span className="ink-fit" data-value={text}>{children}</span>
}

function Settings({ item, last, close, set, remove }: { item: Stat; last: boolean; close: () => void; set: (key: keyof Stat, value: unknown) => void; remove: () => void }) {
  const [problem, warn] = useState('')
  const choices = [[undefined, '变化不上颜色'], ['up', '涨是好事'], ['down', '跌是好事']] as const
  function trend(text: string) {
    const words = text.split(/[\s,，、;；]+/).filter(Boolean), values = words.map(Number)
    if (words.length && (values.length < 2 || values.length > 60 || values.some(value => !Number.isFinite(value)))) return warn('请填 2 至 60 个数字，用逗号隔开。')
    warn('')
    if (values.join() !== (item.trend ?? []).join()) set('trend', words.length ? values : undefined)
  }
  return <>
    {choices.map(([good, name]) => <button key={name} type="button" role="menuitemradio" aria-checked={item.good === good} className="ink-item" onClick={() => { set('good', good); close() }}>
      <Check size={15} style={{ opacity: item.good === good ? 1 : 0 }} /><span>{name}</span></button>)}
    <input aria-label="走势" placeholder="走势，如 3, 5, 4, 8" defaultValue={item.trend?.join(', ') ?? ''} onBlur={event => trend(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); trend(event.currentTarget.value) } }} />
    {problem && <p role="alert" className="ink-data-problem">{problem}</p>}
    <button type="button" role="menuitem" className="ink-item is-danger" disabled={last} onClick={remove}><Trash2 size={15} /><span>删除这个数字</span></button>
  </>
}
