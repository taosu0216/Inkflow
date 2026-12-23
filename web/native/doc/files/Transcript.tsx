import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { moment, readTranscript, transcriptLimits, type Line } from '../../../../src/transcript'
import { Dialog } from '../blocks'

const words = (() => {
  const cutter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : undefined
  return (text: string) => cutter ? Array.from(cutter.segment(text), part => part.segment) : text.match(/[\p{Script=Han}]|[^\s\p{Script=Han}]+\s*|\s+/gu) ?? [text]
})()
/** Speech is written down line by line. Within a line the place is worked out from its length, so it is close, not exact. */
const length = (line: Line, next?: Line) => {
  const spoken = Array.from(line.text).reduce((sum, char) => sum + (/[\u2e80-\uffff]/.test(char) ? .3 : .085), .6)
  return next ? Math.max(.2, Math.min(next.at - line.at, spoken * 1.6)) : spoken
}
function lineAt(lines: Line[], time: number) {
  let low = 0, high = lines.length - 1
  while (low < high) { const middle = Math.ceil((low + high) / 2); if (lines[middle].at <= time + .02) low = middle; else high = middle - 1 }
  return lines[low].at <= time + .02 ? low : -1
}

/** Where in the words of a line someone pressed. */
function pressed(event: MouseEvent, holder: Element) {
  const at = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null }
  const spot = at.caretPositionFromPoint?.(event.clientX, event.clientY), older = spot ? undefined : at.caretRangeFromPoint?.(event.clientX, event.clientY)
  const node = spot?.offsetNode ?? older?.startContainer, offset = spot?.offset ?? older?.startOffset
  if (!node || offset === undefined || !holder.contains(node)) return 0
  const range = document.createRange()
  range.setStart(holder, 0)
  range.setEnd(node, offset)
  return range.toString().length
}

const Row = memo(function Row({ line, next, now, seek }: { line: Line; next?: Line; /** The word being said, in the line being said. */ now?: [number, number]; seek: (time: number) => void }) {
  return <li data-now={now ? '' : undefined}>
    <button type="button" aria-label={'从 ' + moment(line.at) + ' 播放'} onClick={() => seek(line.at)}>{moment(line.at)}</button>
    <p onClick={event => {
      // Words being marked to copy are not a wish to jump.
      if (!document.getSelection()?.isCollapsed) return
      const text = event.currentTarget.querySelector('span')!, at = pressed(event, text)
      let from = 0
      for (const word of words(line.text)) { if (from + word.length > at) break; from += word.length }
      seek(line.at + from / Math.max(1, line.text.length) * length(line, next))
    }}>{line.who && <b>{line.who}</b>}<span>{now ? <>{line.text.slice(0, now[0])}<mark>{line.text.slice(...now)}</mark>{line.text.slice(now[1])}</> : line.text}</span></p>
  </li>
})

export function Transcript({ lines, player }: { lines: Line[]; player: HTMLMediaElement | null }) {
  const [now, tell] = useState<{ line: number; from: number; to: number }>()
  const list = useRef<HTMLOListElement>(null), touched = useRef(0)
  useEffect(() => {
    if (!player) return
    let frame = 0
    const look = () => {
      const time = player.currentTime, at = lineAt(lines, time)
      // Before anyone presses play nothing is being said.
      if (at < 0 || !time && player.paused) return tell(undefined)
      const line = lines[at], place = (time - line.at) / length(line, lines[at + 1]) * line.text.length
      let from = 0, to = 0
      for (const word of words(line.text)) { from = to; to += word.length; if (to > place) break }
      tell(old => old?.line === at && old.from === from && old.to === to ? old : { line: at, from, to })
    }
    const run = () => { look(); if (!player.paused) frame = requestAnimationFrame(run) }
    const start = () => { cancelAnimationFrame(frame); touched.current = 0; run() }
    const events = ['play', 'seeked', 'pause', 'timeupdate'] as const
    player.addEventListener('play', start)
    events.slice(1).forEach(name => player.addEventListener(name, look))
    if (player.paused) look(); else start()
    return () => { cancelAnimationFrame(frame); player.removeEventListener('play', start); events.slice(1).forEach(name => player.removeEventListener(name, look)) }
  }, [player, lines])
  const line = now?.line
  // The list keeps up by itself, unless someone is reading elsewhere in it.
  useEffect(() => {
    const box = list.current, row = line === undefined ? undefined : box?.children[line] as HTMLElement | undefined
    if (!box || !row || Date.now() - touched.current < 5000) return
    const top = row.offsetTop - box.offsetTop, still = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (top < box.scrollTop + 8 || top + row.offsetHeight > box.scrollTop + box.clientHeight * .7) box.scrollTo({ top: top - box.clientHeight * .28, behavior: still ? 'auto' : 'smooth' })
  }, [line])
  const held = useRef(player)
  held.current = player
  const seek = useMemo(() => (time: number) => {
    if (!held.current) return
    held.current.currentTime = time
    touched.current = 0
    void held.current.play().catch(() => {})
  }, [])
  const read = () => { touched.current = Date.now() }
  return <ol ref={list} className="ink-transcript" aria-label="逐字稿" tabIndex={0} onWheel={read} onTouchMove={read}>
    {lines.map((item, index) => <Row key={index} line={item} next={lines[index + 1]} seek={seek} now={now?.line === index ? [now.from, now.to] : undefined} />)}
  </ol>
}

const exact = (at: number) => moment(at) + (at % 1 ? (at % 1).toFixed(2).slice(1) : '')
/** Pasted or picked, and corrected in the same place. Empty takes it away. */
export function TranscriptDialog({ host, lines, save, close }: { /** Outside the text, whose styles are not for a dialog. */ host: Element; lines?: Line[]; save: (lines?: Line[]) => void; close: () => void }) {
  const first = useMemo(() => lines?.map(line => exact(line.at) + ' ' + (line.who ? line.who + '：' : '') + line.text).join('\n') ?? '', [lines])
  const [text, write] = useState(first), [problem, warn] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  function apply() {
    if (text === first) return close()
    if (!text.trim()) { save(undefined); return close() }
    const found = readTranscript(text)
    if (!found.length) return warn('没有找到时间。每句话前面要有时间，如 0:07 大家好。')
    if (found.length > transcriptLimits.lines) return warn('最多 ' + transcriptLimits.lines + ' 句，这份有 ' + found.length + ' 句。')
    if (found.reduce((sum, line) => sum + line.text.length, 0) > transcriptLimits.words) return warn('最多 ' + transcriptLimits.words / 10_000 + ' 万字。')
    if (found.some(line => line.text.length > 5000 || (line.who?.length ?? 0) > 60)) return warn('有一句话超过了 5000 字，请分开写。')
    save(found)
    close()
  }
  return createPortal(<Dialog label="逐字稿" close={close}><form className="ink-transcript-edit" onSubmit={event => { event.preventDefault(); apply() }}>
    <textarea autoFocus aria-label="逐字稿" placeholder={'每句话前面带上时间，例如\n0:00 小林：我们先看这周的数据\n0:07 老周：好'} value={text} onChange={event => { write(event.target.value); warn('') }} />
    {problem && <p role="alert">{problem}</p>}
    <footer><button type="button" onClick={() => picker.current!.click()}>选字幕文件</button><button type="button" onClick={close}>取消</button><button type="submit">确定</button></footer>
    <input ref={picker} style={{ display: 'none' }} type="file" accept=".srt,.vtt,.lrc,.txt,text/plain,text/vtt" onChange={event => {
      const [file] = event.target.files ?? []
      event.target.value = ''
      if (file) void file.text().then(next => { write(next); warn('') })
    }} />
  </form></Dialog>, host)
}
