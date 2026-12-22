import { useState, type ReactNode } from 'react'
import { CalendarDays, Check, ExternalLink, Plus, X } from 'lucide-react'
import { cellProblem, type Cell, type Column } from '../../../../src/review'
import { showDay } from '../days'
import { Calendar } from '../inline'
import { tint } from '../../mark'
import { show } from '../reviewIndex'
import { limits } from '../forms/model'
import { Pop, TextCell } from './cells'

/** What the typed words mean in this column, or why they do not fit. */
export function typed(column: Column, text: string): { value: Cell } | { problem: string } {
  const word = text.trim()
  if (!word) return { value: null }
  const value = column.type === 'number' ? Number(word.replaceAll(',', ''))
    : column.type === 'link' && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(word) ? 'https://' + word : word
  const problem = cellProblem(column, value)
  return problem ? { problem: (column.label || '这一列') + '：' + problem } : { value }
}

type Props = {
  column: Column
  value: Cell | undefined
  label: string
  /** Stores a value. A sentence comes back when it does not fit. */
  save: (value: Cell) => void
  /** Only whoever writes the table may add a choice to it. */
  addOption?: (option: string) => void
  data: Record<string, string | number>
  /** Sent one by one, so it waits until the person leaves the cell. */
  whole?: boolean
  complain: (problem: string) => void
}

const hue = (option: string) => ({ '--chip': tint(option) } as React.CSSProperties)
export const Chip = ({ option }: { option: string }) => <span className="ink-chip" style={hue(option)}>{option}</span>

function Choices({ column, value, save, addOption, close }: { column: Column; value: string; save: (value: Cell) => void; addOption?: (option: string) => void; close: () => void }) {
  const [word, write] = useState('')
  const options = column.options ?? [], found = options.filter(option => option.toLowerCase().includes(word.trim().toLowerCase()))
  const fresh = word.trim() && !options.includes(word.trim()) && !!addOption && options.length < limits.choices
  const pick = (option: string | null) => { close(); save(option) }
  const add = () => { close(); addOption!(word.trim()); }
  return <>
    {(addOption || options.length > 8) && <input aria-label="选项" data-autofocus placeholder={addOption ? '找或新建选项' : '找选项'} maxLength={60} value={word} onChange={event => write(event.target.value)}
      onKeyDown={event => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
        event.preventDefault()
        if (fresh) add(); else if (word.trim() && found[0]) pick(found[0])
      }} />}
    {found.map(option => <button key={option} type="button" role="menuitemradio" aria-checked={option === value} className="ink-item" onClick={() => pick(option)}>
      <span><Chip option={option} /></span>{option === value && <Check size={15} />}</button>)}
    {fresh && <button type="button" role="menuitem" className="ink-item" onClick={add}><Plus size={15} /><span><Chip option={word.trim()} /></span></button>}
    {value && !word && <button type="button" role="menuitem" className="ink-item" onClick={() => pick(null)}><X size={15} /><span>清空</span></button>}
  </>
}

/** A cell that is chosen rather than typed: a button, and what opens beside it. */
function Picker({ label, data, face, clear, children }: { label: string; data: Props['data']; face: ReactNode; clear: () => void; children: (close: () => void) => ReactNode }) {
  const [anchor, open] = useState<HTMLElement>()
  const close = () => { anchor?.focus({ preventScroll: true }); open(undefined) }
  return <>
    <button type="button" {...data} className="ink-pick" aria-label={label} aria-haspopup="dialog" aria-expanded={!!anchor}
      onClick={event => open(anchor ? undefined : event.currentTarget)}
      onKeyDown={event => { if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); clear() } }}>{face}</button>
    {anchor && <Pop anchor={anchor} label={label} role="dialog" close={() => open(undefined)}>{children(close)}</Pop>}
  </>
}

export function ValueCell({ column, value, label, save, addOption, data, whole, complain }: Props) {
  const text = value === undefined || value === null ? '' : String(value)
  const named = label + '，' + (show(column, value) || '空')
  if (column.type === 'check') return <button type="button" {...data} role="checkbox" aria-checked={value === true} aria-label={label} className="ink-box"
    onClick={() => save(value !== true)}>{value === true && <Check size={13} strokeWidth={3} />}</button>
  if (column.type === 'select') return <Picker label={named} data={data} clear={() => save(null)} face={text && <Chip option={text} />}>
    {close => <Choices column={column} value={text} save={save} addOption={addOption} close={close} />}</Picker>
  if (column.type === 'date') return <Picker label={named} data={data} clear={() => save(null)} face={text ? showDay(text) : <CalendarDays className="ink-empty-mark" size={14} />}>
    {close => <>
      <Calendar value={text || new Date().toLocaleDateString('sv')} pick={day => { close(); save(day) }} close={close} />
      {text && <button type="button" className="ink-item" onClick={() => { close(); save(null) }}><X size={15} /><span>清空</span></button>}
    </>}</Picker>
  return <span className="ink-typed">
    <TextCell value={text} label={label} data={data} long={column.type === 'text'} numeric={column.type === 'number'} whole={whole} complain={complain}
      commit={words => { const result = typed(column, words); if ('problem' in result) return result.problem; if (result.value !== (value ?? null)) save(result.value) }} />
    {column.type === 'link' && /^https?:\/\//.test(text) && <a href={text} target="_blank" rel="noopener noreferrer nofollow" aria-label={'打开' + label} title="打开链接"><ExternalLink size={13} /></a>}
  </span>
}
