import { useEffect, useState } from 'react'
import { insist } from '../../../shell/preload'
import type { Address } from './address'
import type { Kind } from './kinds'

export type Size = { width: number; height: number }
export type Taken = { blob: Blob; ending: 'pdf' | 'png' }
export type Paged = Extract<Kind, 'pdf' | 'word' | 'slides'>

/** A file made of pages, whatever wrote it. Pages count from 1, and sizes are in points. */
export type Sheets = {
  count: number
  size(page: number): Promise<Size>
  /** The first page's size, known without asking. It stands in for a page that is not read yet. */
  first: Size
  draw(page: number, width: number, ratio: number, signal: AbortSignal): Promise<HTMLCanvasElement>
  /** Invisible words over a page of this width, so they can be selected and copied. */
  words(page: number, width: number, layer: HTMLDivElement, signal: AbortSignal): Promise<void>
  /** One page as a file of its own. */
  take(page: number): Promise<Taken>
  close(): void
}

export const stopped = (signal: AbortSignal) => { if (signal.aborted) throw new DOMException('stopped', 'AbortError') }
export const pictureOf = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('这一页存不成图片。')), 'image/png'))

// The readers are large. Each is fetched when the first file of its kind comes into view.
const open = async (kind: Paged, address: Address): Promise<Sheets> => {
  const [url, reader] = await Promise.all([address(), insist<typeof import('./pdf') | typeof import('./office')>(() => kind === 'pdf' ? import('./pdf') : import('./office'))
    .catch(() => { throw Error('这个文件暂时打不开。请检查网络后重试。') })])
  return reader.open(url, kind)
}

// The card and the large view show the same file, so they share one reading of it.
const kept = new Map<string, { sheets: Promise<Sheets>; users: number }>()
function borrow(src: string, kind: Paged, address: Address) {
  const key = kind + src
  const entry = kept.get(key) ?? { sheets: open(kind, address), users: 0 }
  kept.set(key, entry)
  entry.users++
  const drop = () => { if (kept.get(key) === entry) kept.delete(key) }
  entry.sheets.catch(drop)
  return { sheets: entry.sheets, release: () => {
    entry.users--
    // Opening the large view hands the file over, so it waits a moment for the next reader.
    setTimeout(() => { if (entry.users || kept.get(key) !== entry) return; drop(); entry.sheets.then(sheets => sheets.close(), () => {}) }, 3000)
  } }
}

export function useSheets(src: string, kind: Paged, address: Address) {
  const [state, set] = useState<{ sheets?: Sheets; problem?: string }>({})
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    set({})
    const { sheets, release } = borrow(src, kind, address)
    sheets.then(sheets => { if (current) set({ sheets }) }, (error: Error) => { if (current) set({ problem: error.message }) })
    return () => { current = false; release() }
  }, [src, kind, address, attempt])
  return { ...state, retry: () => retry(value => value + 1) }
}
