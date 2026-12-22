import { useCallback, useEffect, useRef, useState } from 'react'

/** Where one string stopped matching another: the start, the end in the old one, and what stands there now. */
export function changed(before: string, after: string) {
  let from = 0, keep = 0
  while (from < before.length && before[from] === after[from]) from++
  while (keep < before.length - from && keep < after.length - from && before[before.length - 1 - keep] === after[after.length - 1 - keep]) keep++
  return { from, to: before.length - keep, text: after.slice(from, after.length - keep) }
}

/** Two people who changed one field since it was last the same. Neither loses a word; where both changed one place, both stay. */
export function mergeText(base: string, mine: string, theirs: string) {
  if (mine === base || mine === theirs) return theirs
  if (theirs === base) return mine
  const a = changed(base, mine), b = changed(base, theirs)
  const [first, second] = a.from >= b.to ? [b, a] : b.from >= a.to ? [a, b] : [undefined, undefined]
  if (first && second) return base.slice(0, first.from) + first.text + base.slice(first.to, second.from) + second.text + base.slice(second.to)
  return base.slice(0, b.from) + b.text + a.text + base.slice(Math.max(a.to, b.to))
}

/** A field that lives inside one stored value. It is written after a pause or on leaving, merged with what others wrote meanwhile. */
export function useDraft(saved: string, save: (text: string) => void) {
  const [draft, show] = useState(saved)
  const state = useRef({ base: saved, draft: saved, saved, save })
  state.current.saved = saved
  state.current.save = save
  const change = useCallback((text: string) => { state.current.draft = text; show(text) }, [])
  const commit = useCallback(() => {
    const now = state.current
    if (now.draft === now.base) return
    const next = mergeText(now.base, now.draft, now.saved)
    now.base = next
    change(next)
    if (next !== now.saved) now.save(next)
  }, [change])
  useEffect(() => {
    const now = state.current
    if (saved === now.base) return
    const next = mergeText(now.base, now.draft, saved)
    now.base = saved
    change(next)
  }, [saved, change])
  useEffect(() => { const timer = setTimeout(commit, 700); return () => clearTimeout(timer) }, [draft, commit])
  useEffect(() => commit, [commit])
  return [draft, change, commit] as const
}
