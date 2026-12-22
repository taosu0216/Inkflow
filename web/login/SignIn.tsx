import { useEffect, useState, type FormEvent } from 'react'
import { workspaceApi, type WorkspaceInfo } from '../workspace-api'
import { arrive, goToGoogle, reason, tryAs, useWays } from './open'

type Props = { next?: string; message?: string; taken?: boolean }
/** After Google, the page that started is where to return. The front page says nothing about one's works. */
const here = (next?: string) => next ?? (location.pathname === '/' ? '/new?open=workspace' : location.pathname)

/** Signing in, and for a temporary account binding an address, which is the same two steps. */
export default function SignIn({ next, message, taken }: Props) {
  const ways = useWays()
  const [temporary, setTemporary] = useState(false)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code' | 'taken'>(taken ? 'taken' : 'email')
  // Set when a checked code found another account. Unknown after Google, which only says it is taken.
  const [works, setWorks] = useState<number>()
  const [move, setMove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(message ?? '')
  const [wait, setWait] = useState(0)
  useEffect(() => { void workspaceApi<WorkspaceInfo>('session').then(info => setTemporary(!!info.user.temporary), () => {}) }, [])
  useEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])
  const run = (task: () => Promise<void>) => {
    setBusy(true)
    setError('')
    task().catch(failure => setError(reason(failure))).finally(() => setBusy(false))
  }
  const send = () => run(async () => {
    await workspaceApi('login/code', 'POST', { email })
    setStep('code')
    setCode('')
    setWait(60)
  })
  const verify = (choice?: 'switch' | 'move', typed = code) => run(async () => {
    const result = await workspaceApi<{ taken?: boolean; works?: number }>('login/verify', 'POST', { email, code: typed, choice })
    if (!result.taken) return arrive(next)
    setWorks(result.works)
    setStep('taken')
  })
  const submit = (action: () => void) => (event: FormEvent) => {
    event.preventDefault()
    if (!busy) action()
  }
  // Reached from Google, the choice is made by going there again.
  const byGoogle = step === 'taken' && !code
  const title = step === 'taken' ? '这个邮箱已有账户' : temporary ? '绑定邮箱' : '登录 inkFlow'

  if (ways && !ways.any) return <div className="if-stack"><h2 id="ink-account-title">登录</h2><p>这个站点还没有配置登录方式。</p></div>
  return <div className="if-stack" aria-busy={busy}>
    <h2 id="ink-account-title">{title}</h2>
    {step === 'email' && <>
      {temporary && <p>绑定后，换设备也能找回作品。</p>}
      {ways?.email && <form className="if-stack" onSubmit={submit(send)}>
        <input className="if-input" type="email" name="email" aria-label="邮箱" placeholder="邮箱" autoComplete="email" required autoFocus maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
        <button className="if-primary" disabled={busy}>发送验证码</button>
      </form>}
      {ways?.google && <button type="button" className="if-secondary" disabled={busy} onClick={() => run(() => goToGoogle({ intent: 'signin', next: here(next) }))}>用 Google 继续</button>}
    </>}
    {step === 'code' && <form className="if-stack" onSubmit={submit(() => verify())}>
      <p>验证码已发到 <strong>{email}</strong></p>
      {/* No maxLength: a pasted "123 456" has to survive until the spaces are gone. */}
      <input className="if-input ink-code" aria-label="6 位验证码" inputMode="numeric" autoComplete="one-time-code" name="code" required autoFocus pattern="[0-9]{6}"
        value={code} onChange={event => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, 6)
          setCode(digits)
          // The last digit is all there is to decide.
          if (digits.length === 6 && digits !== code && !busy) verify(undefined, digits)
        }} />
      <button className="if-primary" disabled={busy || code.length !== 6}>{temporary ? '绑定' : '登录'}</button>
      <div className="ink-links">
        <button type="button" className="if-quiet" disabled={busy || wait > 0} onClick={send}>{wait ? wait + ' 秒后可重发' : '重新发送'}</button>
        <button type="button" className="if-quiet" disabled={busy} onClick={() => { setStep('email'); setError('') }}>换个邮箱</button>
      </div>
    </form>}
    {step === 'taken' && <>
      {/* With works to bring, the keyboard starts on the box, where Enter decides nothing. */}
      <p>两个账户不会合并。</p>
      {works !== 0 && <label className="ink-check"><input type="checkbox" autoFocus checked={move} onChange={event => setMove(event.target.checked)} />
        <span>带上现在的{works ? ' ' + works + ' 件' : ''}作品和空间</span></label>}
      {works !== 0 && !move && <p role="status">不带的话，这些作品会找不回。</p>}
      <button type="button" className="if-primary" autoFocus={works === 0} disabled={busy} onClick={() => byGoogle
        ? run(() => goToGoogle({ intent: 'switch', move, next: here(next) })) : verify(move ? 'move' : 'switch')}>登录那个账户</button>
    </>}
    {error && <p role="alert">{error}</p>}
    {ways?.local && step !== 'taken' && <div className="ink-local">{step === 'code' ? '本机不发邮件，验证码在服务日志里。' : <><span>测试账号</span>
      {['小林', '陈晨', '阿远'].map(name => <button key={name} type="button" className="if-quiet" disabled={busy} onClick={() => run(() => tryAs(name, next))}>{name}</button>)}</>}</div>}
  </div>
}
