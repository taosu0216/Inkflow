// The command panel: what opens it and what it remembers. The panel itself is fetched apart.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RoomSummary } from '../../src/platform'
import { readPreference, writePreference } from './api'
import type Panel from './Palette'

export type Visit = Pick<RoomSummary, 'id' | 'title' | 'kind'>

export const openPalette = () => { dispatchEvent(new Event('inkflow:palette')) }
export const shortcut = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'

/** The works this browser had open, the latest first. */
export function visits(): Visit[] {
  try {
    const list = JSON.parse(readPreference('recent'))
    return Array.isArray(list) ? list : []
  } catch { return [] }
}
export function visited({ id, title, kind }: Visit) {
  writePreference('recent', JSON.stringify([{ id, title, kind }, ...visits().filter(item => item.id !== id)].slice(0, 20)))
}

let panel: typeof Panel | undefined
const fetchPanel = () => import('./Palette').then(module => panel = module.default)

/** ⌘K, and whatever else asks for the panel. Gives the panel to draw while it is open, and the way to close it. */
export function usePalette() {
  const [Shown, show] = useState<typeof Panel>()
  const wanted = useRef(false)
  const set = useCallback((open: boolean) => {
    wanted.current = open
    if (!open) show(undefined)
    else if (panel) show(() => panel)
    // A piece that fails to arrive leaves the page, and what was typed in it, as they were.
    else void fetchPanel().then(found => { if (wanted.current) show(() => found) }, () => { wanted.current = false })
  }, [])
  useEffect(() => {
    // Fetched once the page is quiet, so the first press does not wait for the network.
    const quiet = setTimeout(() => void fetchPanel().catch(() => {}), 1200)
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.isComposing || event.key.toLowerCase() !== 'k') return
      // Over selected words in a document the same keys make a link, which the document does itself.
      if ((event.target as Element).matches?.('.ProseMirror[role="textbox"]') && String(getSelection())) return
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      // Another dialog in front keeps the page to itself.
      if (wanted.current || !document.querySelector('dialog:modal')) set(!wanted.current)
    }
    const ask = () => set(true)
    // Before anything on the page, so that a field which keeps its keys to itself does not keep this one.
    addEventListener('keydown', key, true)
    addEventListener('inkflow:palette', ask)
    return () => {
      clearTimeout(quiet)
      wanted.current = false
      removeEventListener('keydown', key, true)
      removeEventListener('inkflow:palette', ask)
    }
  }, [])
  return [Shown, useCallback(() => set(false), [])] as const
}
