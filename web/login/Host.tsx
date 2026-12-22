import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { openAccount, tryAs, type Ask } from './open'
import SignIn from './SignIn'
import './login.css'

/** What the address says after a round trip to Google, or after a link to sign in. */
const arrivals: Record<string, Ask> = {
  login: { view: 'login' },
  'google-taken': { view: 'taken' },
  'google-unverified': { view: 'login', message: '这个 Google 账号的邮箱还没有验证，请换一种方式。' },
  'google-other': { view: 'notice', message: '请选邮箱和这个账户一致的 Google 账号。' },
  'google-expired': { view: 'login', message: '登录状态变了，请重新试一次。' },
  'google-failed': { view: 'login', message: 'Google 登录没有完成，请重新试一次。' },
}

/** The small window for signing in, above whatever page asked for it. */
export default function AccountHost() {
  const [ask, set] = useState<Ask>()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const listen = (event: Event) => set((event as CustomEvent<Ask>).detail)
    window.addEventListener('inkflow:account', listen)
    const said = new URLSearchParams(location.hash.slice(1)), named = arrivals[said.get('account') ?? ''], test = said.get('test')
    if (test) {
      history.replaceState(null, '', location.pathname + location.search)
      tryAs(test).catch(() => openAccount({ view: 'login', message: '测试账号只能在本机使用。' }))
    }
    if (named) {
      history.replaceState(null, '', location.pathname + location.search)
      openAccount(named)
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
    {ask.view === 'notice' ? <div className="if-stack"><h2 id="ink-account-title">Google 没有绑定</h2><p role="alert">{ask.message}</p></div>
      : <SignIn key={ask.view} taken={ask.view === 'taken'} next={ask.next} message={ask.message} />}
  </dialog>
}
