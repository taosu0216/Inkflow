import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node } from '@tiptap/pm/model'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, MonitorSpeaker, Printer } from 'lucide-react'

export type Slide = { from: number; to: number; title: string; notes: string }

/** A large heading or a divider starts a slide. The document needs no second copy for the talk. */
export function slidesIn(doc: Node): Slide[] {
  const slides: Slide[] = []
  let empty = true
  doc.forEach((node, from) => {
    const heading = node.type.name === 'heading' && node.attrs.level <= 2, divider = node.type.name === 'horizontalRule'
    if (!slides.length || (heading || divider) && !empty) { slides.push({ from, to: from, title: '', notes: '' }); empty = true }
    const slide = slides[slides.length - 1]
    slide.to = from + node.nodeSize
    if (node.type.name === 'notes') {
      try { slide.notes += (slide.notes && '\n\n') + String(JSON.parse(node.attrs.data).text ?? '') } catch { /* The block itself reports what is wrong. */ }
    } else if (node.type.name === 'speakerNotes') slide.notes += (slide.notes && '\n\n') + node.textContent
    else if (!divider && (node.isAtom || node.content.size)) {
      empty = false
      if (!slide.title) slide.title = node.textContent.trim().slice(0, 80)
    }
  })
  // A divider at the very end starts nothing.
  if (empty && slides.length > 1 && !slides[slides.length - 1].notes) slides[slides.length - 2].to = slides.pop()!.to
  return slides
}

const key = new PluginKey<{ at?: number; marks: DecorationSet }>('slides')
function marksFor(doc: Node, at?: number) {
  if (at === undefined) return DecorationSet.empty
  const marks: Decoration[] = []
  slidesIn(doc).forEach((slide, index) => doc.nodesBetween(slide.from, slide.to, (node, pos, parent) => {
    if (parent === doc && pos >= slide.from) marks.push(Decoration.node(pos, pos + node.nodeSize,
      { class: (index === at ? 'is-on' : 'is-off') + (pos === slide.from ? ' is-start' : '') }))
    return false
  }))
  return DecorationSet.create(doc, marks)
}
export const Slides = Extension.create({
  name: 'slides',
  addProseMirrorPlugins: () => [new Plugin({
    key,
    state: {
      init: (): { at?: number; marks: DecorationSet } => ({ marks: DecorationSet.empty }),
      apply(tr, old, _, state) {
        const move = tr.getMeta(key) as { at?: number } | undefined
        if (!move && !tr.docChanged) return old
        const at = move ? move.at : old.at
        return { at, marks: marksFor(state.doc, at) }
      },
    },
    props: { decorations: state => key.getState(state)?.marks },
  })],
})

const clock = (seconds: number) => String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')

function Speaker({ slides, at, go, close }: { slides: Slide[]; at: number; go: (to: number) => void; close: () => void }) {
  const [target, attach] = useState<HTMLElement>()
  const [time, tick] = useState(0)
  const latest = useRef({ go, close, at })
  latest.current = { go, close, at }
  useEffect(() => {
    // The window opened from the button click, so the browser allows it. It holds no address and no credential.
    const popup = window.open('', 'inkflow-speaker', 'width=760,height=620')
    if (!popup) { latest.current.close(); return }
    popup.document.title = '演讲者视图'
    popup.document.documentElement.lang = 'zh-CN'
    popup.document.head.innerHTML = '<style>body{margin:0;padding:28px 34px;background:#191816;color:#f1ede4;font:16px/1.6 system-ui,"PingFang SC",sans-serif}header{display:flex;justify-content:space-between;color:#9a9387;font-variant-numeric:tabular-nums}h1{margin:14px 0 6px;font-size:26px;line-height:1.35}p{white-space:pre-wrap;font-size:21px;line-height:1.65;min-height:180px}small{color:#9a9387}button{margin:22px 10px 0 0;padding:9px 18px;border:0;border-radius:9px;background:#34312d;color:inherit;font:inherit;cursor:pointer}button:disabled{opacity:.4}</style>'
    popup.document.body.replaceChildren()
    const started = Date.now(), timer = setInterval(() => popup.closed ? latest.current.close() : tick(Math.floor((Date.now() - started) / 1000)), 500)
    const press = (event: KeyboardEvent) => { const step = stepFor(event); if (step) { event.preventDefault(); latest.current.go(latest.current.at + step) } }
    popup.addEventListener('keydown', press)
    attach(popup.document.body)
    return () => { clearInterval(timer); popup.close() }
  }, [])
  const slide = slides[at], next = slides[at + 1]
  return target ? createPortal(<>
    <header><span>第 {at + 1} 页，共 {slides.length} 页</span><time>{clock(time)}</time></header>
    <h1>{slide?.title || '（没有标题）'}</h1>
    <p>{slide?.notes || '这一页没有备注。'}</p>
    <small>下一页：{next ? next.title || '（没有标题）' : '没有了'}</small><br />
    <button disabled={!at} onClick={() => go(at - 1)}>上一页</button><button disabled={!next} onClick={() => go(at + 1)}>下一页</button>
  </>, target) : null
}

const stepFor = (event: KeyboardEvent) => event.metaKey || event.ctrlKey || event.altKey ? 0
  : ['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key) ? -1 : 0

export function Deck({ editor }: { editor: Editor }) {
  const slides = useMemo(() => slidesIn(editor.state.doc), [editor.state.doc])
  const [wanted, turn] = useState(0)
  const [speaking, speak] = useState(false)
  const at = Math.min(wanted, slides.length - 1), several = slides.length > 1
  const go = (to: number) => turn(Math.max(0, Math.min(slides.length - 1, to)))
  const latest = useRef(at)
  latest.current = at
  useEffect(() => {
    editor.view.dispatch(editor.state.tr.setMeta(key, { at: several ? at : undefined }))
    editor.view.dom.closest('.ink-page')?.scrollTo({ top: 0 })
  }, [editor, at, several])
  useEffect(() => () => { if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(key, {})) }, [editor])
  useEffect(() => {
    if (!several) return
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.target as HTMLElement).closest?.('input,select,textarea,dialog,[role="radio"],summary') || event.key === ' ' && (event.target as HTMLElement).closest?.('button')) return
      const step = stepFor(event), to = event.key === 'Home' ? 0 : event.key === 'End' ? slides.length - 1 : step ? latest.current + step : undefined
      if (to === undefined) return
      event.preventDefault()
      go(to)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [several, slides.length])
  // A crowded slide shrinks until it fits. Past the limit it scrolls, because smaller words could not be read.
  useLayoutEffect(() => {
    const words = editor.view.dom, page = words.closest<HTMLElement>('.ink-page')
    if (!page || !several) return
    let frame = 0
    const fit = () => {
      words.style.zoom = ''
      const over = page.scrollHeight / page.clientHeight
      if (over > 1.01) words.style.zoom = String(Math.max(.6, 1 / over - .01))
    }
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit) }
    const before = () => { words.style.zoom = ''; document.documentElement.style.background = getComputedStyle(page).getPropertyValue('--paper') }
    const after = () => { document.documentElement.style.background = ''; later() }
    later()
    // Pictures and previews settle a little after the slide appears.
    const settled = setTimeout(later, 400)
    window.addEventListener('resize', later)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settled)
      window.removeEventListener('resize', later)
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
      document.documentElement.style.background = ''
      words.style.zoom = ''
    }
  }, [editor, at, several])
  return <div className="ink-deck" role="toolbar" aria-label="放映">
    {several && <><button type="button" aria-label="上一页" title="上一页 · ←" disabled={!at} onClick={() => go(at - 1)}><ChevronLeft size={18} /></button>
      <span role="status">{at + 1} / {slides.length}</span>
      <button type="button" aria-label="下一页" title="下一页 · →" disabled={at === slides.length - 1} onClick={() => go(at + 1)}><ChevronRight size={18} /></button></>}
    {several && <button type="button" aria-pressed={speaking} aria-label="演讲者视图" title="演讲者视图：在另一个窗口看备注" onClick={() => speak(!speaking)}><MonitorSpeaker size={17} /></button>}
    <button type="button" aria-label="打印或存成 PDF" title="打印或存成 PDF" onClick={() => window.print()}><Printer size={16} /></button>
    {speaking && <Speaker slides={slides} at={at} go={go} close={() => speak(false)} />}
  </div>
}
