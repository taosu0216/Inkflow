import type { Editor } from '@tiptap/core'

const name = 'section'

/** Never copies the current fragment, which may hold a permission to edit. */
export const sectionLink = (heading: string) =>
  location.origin + location.pathname + '#' + new URLSearchParams({ [name]: heading.trim() })

/** Scrolls to the linked heading once its text has arrived. */
export function openSection(editor: Editor) {
  const wanted = () => new URLSearchParams(location.hash.slice(1)).get(name)
  let done = false
  function find() {
    const text = wanted()
    if (done || !text || editor.isDestroyed) return
    const heading = [...editor.view.dom.querySelectorAll('h1, h2, h3, h4, h5, h6')].find(node => node.textContent?.trim() === text)
    if (!heading) return
    done = true
    heading.scrollIntoView({ block: 'start' })
  }
  const again = () => { done = false; find() }
  // Someone who starts reading or writing has taken over.
  const stop = () => { done = true }
  const frame = requestAnimationFrame(find)
  editor.on('update', find)
  window.addEventListener('hashchange', again)
  window.addEventListener('wheel', stop, { passive: true, once: true })
  window.addEventListener('pointerdown', stop, { once: true })
  return () => {
    cancelAnimationFrame(frame)
    editor.off('update', find)
    window.removeEventListener('hashchange', again)
    window.removeEventListener('wheel', stop)
    window.removeEventListener('pointerdown', stop)
  }
}
