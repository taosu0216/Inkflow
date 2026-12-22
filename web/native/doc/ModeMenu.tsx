import { useEffect, useRef, useState } from 'react'
import { BookOpen, Check, ChevronDown, PencilLine } from 'lucide-react'
import type { DocumentTheme } from '../../../src/native'

export const themes: [DocumentTheme, string, string][] = [
  ['ink', '墨白', '宋体标题，黑体正文'], ['paper', '宣纸', '暖底宋体，适合长文'],
  ['pine', '松石', '黑体标题，适合方案'], ['night', '夜读', '深色背景'],
]

export function ModeMenu({ reading, read, theme, setTheme }: {
  reading: boolean
  read: (value: boolean) => void
  theme: DocumentTheme
  setTheme: (theme: DocumentTheme) => void
}) {
  const [open, toggle] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) toggle(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const Icon = reading ? BookOpen : PencilLine
  const choose = (value: boolean) => { read(value); toggle(false); trigger.current?.focus() }
  return <div className="ink-mode" ref={root} onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    toggle(false)
    trigger.current?.focus()
  }}>
    <button type="button" ref={trigger} className="ink-switch" aria-label="模式和主题" title="模式和主题" aria-expanded={open} onClick={() => toggle(!open)}>
      <Icon size={16} strokeWidth={1.75} /><span>{reading ? '阅读' : '编辑'}</span><ChevronDown size={14} />
    </button>
    {open && <div className="ink-menu" role="group" aria-label="模式和主题">
      <button type="button" className="ink-item" aria-pressed={!reading} onClick={() => choose(false)}>
        <PencilLine size={16} strokeWidth={1.75} /><span>编辑正文</span>{!reading && <Check size={15} />}</button>
      <button type="button" className="ink-item" aria-pressed={reading} onClick={() => choose(true)}>
        <BookOpen size={16} strokeWidth={1.75} /><span>读者视角</span>{reading && <Check size={15} />}</button>
      <small>文档主题，读者也会看到</small>
      <div className="ink-themes">
        {themes.map(([id, name, hint]) => <button type="button" key={id} aria-pressed={id === theme} title={hint} onClick={() => setTheme(id)}>
          <i data-theme={id} aria-hidden="true">文</i>{name}</button>)}
      </div>
    </div>}
  </div>
}
