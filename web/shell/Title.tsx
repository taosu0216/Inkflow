import { createContext, useContext, useEffect, useRef, useState } from 'react'

/** Set while this person may rename the work. */
export const RenameContext = createContext<((title: string) => void) | undefined>(undefined)

/** The name of the work, written where it stands. It reads as plain text until someone presses it. */
export function Title({ title }: { title: string }) {
  const rename = useContext(RenameContext), input = useRef<HTMLInputElement>(null)
  const [text, write] = useState(title)
  // Someone else may rename the work. That never takes the words from under a person typing here.
  useEffect(() => { if (document.activeElement !== input.current) write(title) }, [title])
  if (!rename) return <span title={title}>{title}</span>
  return <span className="ink-worktitle" data-text={text || '未命名'}>
    <input ref={input} aria-label="作品名称" maxLength={120} placeholder="未命名" value={text} title={title} onChange={event => write(event.target.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        // Keys pressed here belong to the name, not to the board or the page.
        event.stopPropagation()
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') { event.currentTarget.value = title; write(title); event.currentTarget.blur() }
      }}
      onBlur={event => {
        const next = event.currentTarget.value.trim()
        if (next && next !== title) rename(next)
        write(next || title)
      }} />
  </span>
}
