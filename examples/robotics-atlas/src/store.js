import { useCallback, useEffect, useRef, useState } from 'react'
import { byName } from './model.js'

const clean = value => ({
  saved: (Array.isArray(value?.saved) ? value.saved : []).filter(n => byName.has(n)),
  compare: (Array.isArray(value?.compare) ? value.compare : []).filter(n => byName.has(n)).slice(0, 4),
})

/** Each reader keeps one private row. Without the host the lists last until the page closes. */
export function useLists() {
  const [lists, setLists] = useState({ saved: [], compare: [] })
  const [notice, setNotice] = useState('')
  const current = useRef(lists), touched = useRef(false), queue = useRef(Promise.resolve())
  useEffect(() => {
    window.inkflow?.data?.list('saved').then(rows => {
      if (touched.current) return
      current.current = clean(rows.find(r => r.key === 'lists')?.value)
      setLists(current.current)
    }).catch(() => setNotice('没有读到之前的收藏，刷新后可重试。'))
  }, [])
  const toggle = useCallback((kind, name) => {
    const now = current.current[kind], has = now.includes(name)
    if (!has && kind === 'compare' && now.length === 4) { setNotice('最多对比 4 家，请先移除一家。'); return }
    touched.current = true
    current.current = { ...current.current, [kind]: has ? now.filter(n => n !== name) : [...now, name] }
    setLists(current.current); setNotice('')
    const value = current.current
    queue.current = queue.current.then(() => window.inkflow?.data?.put('saved', 'lists', value))
      .catch(() => setNotice('这次改动没有保存，刷新后会丢失。'))
  }, [])
  return { lists, toggle, notice, clearNotice: () => setNotice('') }
}
