import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import Check from 'kubai-icons-react/line/icons/check'
import ChevronDown from 'kubai-icons-react/line/icons/chevron-down'

export type Choice = { value: string; label: string; group?: string; disabled?: boolean }

/** One answer out of a list that can grow. The list floats above the page, so nothing around it moves or cuts it off. */
export function Pick({ label, value, choices, change, disabled, empty = '请选择' }: {
  label: string; value: string; choices: Choice[]; change: (value: string) => void; disabled?: boolean; empty?: string
}) {
  const [open, show] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null)
  const chosen = choices.find(item => item.value === value)
  const rows = () => [...list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []]
  useLayoutEffect(() => {
    const node = list.current, from = trigger.current
    if (!open || !node || !from) return
    node.showPopover()
    const at = from.getBoundingClientRect()
    node.style.minWidth = at.width + 'px'
    const { offsetWidth: width, offsetHeight: height } = node
    node.style.left = Math.max(8, Math.min(at.left, innerWidth - width - 8)) + 'px'
    const above = at.bottom + height + 12 > innerHeight && at.top > height + 12
    node.style.top = (above ? at.top - height - 6 : at.bottom + 6) + 'px'
    node.dataset.above = String(above)
  }, [open])
  useEffect(() => {
    if (!open) return
    ;(list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]') ?? rows()[0])?.focus()
    // The list does not travel with its button, so moving the page puts it away.
    const moved = (event: Event) => { if (!list.current?.contains(event.target as Node)) show(false) }
    addEventListener('scroll', moved, true)
    addEventListener('resize', moved)
    return () => {
      removeEventListener('scroll', moved, true)
      removeEventListener('resize', moved)
    }
  }, [open])
  function close() {
    show(false)
    trigger.current?.focus()
  }
  function key(event: KeyboardEvent) {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step) {
      event.preventDefault()
      const all = rows(), at = all.indexOf(document.activeElement as HTMLButtonElement)
      all[(at + step + all.length) % all.length]?.focus()
    } else if (event.key === 'Escape') {
      // Only the list closes. The panel or dialog around it stays.
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }
  return <div className="if-choose" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) show(false) }}>
    <button ref={trigger} type="button" className="if-choose-value" aria-haspopup="listbox" aria-expanded={open}
      aria-label={label + '：' + (chosen?.label ?? empty)} disabled={disabled} onClick={() => show(!open)}>
      <span>{chosen?.label ?? empty}</span><ChevronDown trigger="auto" size={15} strokeWidth={1.9} />
    </button>
    {/* Safari does not focus a clicked button, so the press must not take focus away first. */}
    {open && <div ref={list} popover="manual" className="if-choose-list" role="listbox" aria-label={label} onKeyDown={key} onMouseDown={event => event.preventDefault()}>
      {choices.map((item, index) => <div key={item.value} role="presentation">
        {item.group && item.group !== choices[index - 1]?.group && <small>{item.group}</small>}
        <button type="button" role="option" aria-selected={item.value === value} disabled={item.disabled}
          onClick={() => { close(); if (item.value !== value) change(item.value) }}>
          <span>{item.label}</span>{item.value === value && <Check trigger="none" size={15} strokeWidth={2.2} />}
        </button>
      </div>)}
    </div>}
  </div>
}
