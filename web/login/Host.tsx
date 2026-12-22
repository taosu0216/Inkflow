import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { openAccount, tryAs, type Ask } from './open'
import SignIn from './SignIn'
import './login.css'

/** The small window for signing in, above whatever page asked for it. */
export default function AccountHost() {
  const [ask, set] = useState<Ask>()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const listen = (event: Event) => set((event as CustomEvent<Ask>).detail)
    window.addEventListener('inkflow:account', listen)
    const test = new URLSearchParams(location.hash.slice(1)).get('test')
    if (test) {
      history.replaceState(null, '', location.pathname + location.search)
      tryAs(test).catch(() => openAccount({ view: 'login', message: '测试账号只能在本机使用。' }))
    }
    return () => window.removeEventListener('inkflow:account', listen)
  }, [])
  useEffect(() => { if (ask && !dialog.current?.open) dialog.current?.showModal() }, [ask])
  if (!ask) return null
  const close = () => dialog.current?.close()
  return <dialog className="if-ui if-copy ink-account" ref={dialog} aria-labelledby="ink-account-title" onClose={() => set(undefined)}
    // Keys typed here must not reach the shortcuts of the page behind.
    onKeyDown={event => event.stopPropagation()}>
    <button type="button" className="if-icon ink-close" aria-label="关闭" onClick={close}><X size={18} strokeWidth={1.75} /></button>
    <SignIn key={ask.view} taken={ask.view === 'taken'} next={ask.next} message={ask.message} />
  </dialog>
}
