import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MessageSquareText } from 'lucide-react'
import { wordsAnchor, wordsEvent, type ChosenWords } from './anchors'

/** Stands beside words chosen in a web page. The button is outside the page, so the page cannot press it. */
export function WordsBar({ annotate }: { annotate: (anchor: string, quote: string) => void }) {
  const [words, show] = useState<ChosenWords>()
  const [place, setPlace] = useState<{ left: number; top: number }>()
  const root = useRef<HTMLSpanElement>(null), bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const surface = root.current?.closest('.if-surface')
    if (!surface) return
    const chosen = (event: Event) => show((event as CustomEvent<ChosenWords | undefined>).detail ?? undefined)
    const leave = (event: Event) => { if (!bar.current?.contains(event.target as Node)) show(undefined) }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') show(undefined) }
    surface.addEventListener(wordsEvent, chosen)
    document.addEventListener('pointerdown', leave, true)
    addEventListener('keydown', key)
    return () => {
      surface.removeEventListener(wordsEvent, chosen)
      document.removeEventListener('pointerdown', leave, true)
      removeEventListener('keydown', key)
    }
  }, [])
  useLayoutEffect(() => {
    const node = bar.current
    if (!words || !node) return
    const { start, end, frame } = words, { offsetWidth: width, offsetHeight: height } = node
    // A phone's own selection menu sits above the text.
    const below = end.bottom + height + 12 < frame.bottom && (start.top < frame.top + height + 12 || innerWidth < 600)
    const edge = below ? end : start
    setPlace({
      left: Math.max(frame.left + 8, Math.min((edge.left + edge.right - width) / 2, frame.right - width - 8)),
      top: below ? end.bottom + 8 : Math.max(frame.top + 4, start.top - height - 8),
    })
  }, [words])
  return <><span ref={root} hidden />{words && <div ref={bar} className="if-ui if-words" style={place ?? { visibility: 'hidden' }}>
    <button type="button" onClick={() => {
      const chosen = wordsAnchor(words)
      show(undefined)
      words.clear?.()
      if (chosen) annotate(chosen.anchor, chosen.quote)
    }}><MessageSquareText size={16} />评论</button>
  </div>}</>
}
