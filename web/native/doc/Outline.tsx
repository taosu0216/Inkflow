import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'

type Heading = { text: string; level: number; pos: number }

export function Outline({ editor }: { editor: Editor }) {
  const [headings, set] = useState<Heading[]>([])
  const [current, mark] = useState(0)
  useEffect(() => {
    const page = editor.view.dom.closest<HTMLElement>('.ink-page')!
    let frame = 0
    function read() {
      const next: Heading[] = []
      editor.state.doc.forEach((node, pos) => {
        if (node.type.name === 'heading' && node.textContent.trim()) next.push({ text: node.textContent, level: Number(node.attrs.level), pos })
      })
      set(old => JSON.stringify(old) === JSON.stringify(next) ? old : next)
      const top = page.getBoundingClientRect().top + 96
      let active = 0
      next.forEach((heading, index) => {
        const dom = editor.view.nodeDOM(heading.pos)
        if (dom instanceof Element && dom.getBoundingClientRect().top <= top) active = index
      })
      mark(active)
    }
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; if (!editor.isDestroyed) read() })
    }
    read()
    editor.on('update', schedule)
    page.addEventListener('scroll', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      editor.off('update', schedule)
      page.removeEventListener('scroll', schedule)
    }
  }, [editor])
  if (headings.length < 3) return null
  const base = Math.min(...headings.map(heading => heading.level))
  const depth = (level: number) => Math.min(3, level - base)
  return <nav className="ink-outline" aria-label="目录">
    <div className="ink-ticks" aria-hidden="true">
      {headings.slice(0, 40).map((heading, index) => <i key={index} data-depth={depth(heading.level)} data-current={index === current || undefined} />)}
    </div>
    <div className="ink-contents">
      {headings.map((heading, index) => <button type="button" key={index} aria-current={index === current || undefined}
        style={{ paddingLeft: 14 + depth(heading.level) * 14 }} onClick={() => {
          const node = editor.view.nodeDOM(heading.pos)
          const still = matchMedia('(prefers-reduced-motion: reduce)').matches
          if (node instanceof Element) node.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
        }}>{heading.text}</button>)}
    </div>
  </nav>
}
