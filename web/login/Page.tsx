import { MARK } from '../shell/home/mark.js'
import { arrival } from './open'
import SignIn from './SignIn'
import './login.css'

/** Signing in from the front page, or back from Google. Nothing is open yet, so there is nothing to show behind it. */
export default function LoginPage() {
  const ask = arrival() ?? { view: 'login' as const }
  return <main className="if-ui ink-login">
    <a href="/" aria-label="返回首页"><svg viewBox="0 0 32 32" width="40" height="40" aria-hidden="true"><path fill="currentColor" d={MARK} /></svg></a>
    {ask.view === 'notice' ? <div className="if-stack"><h2 id="ink-account-title">Google 没有绑定</h2><p role="alert">{ask.message}</p><a className="if-secondary" href="/new?open=workspace">返回我的作品</a></div>
      : <SignIn taken={ask.view === 'taken'} message={ask.message} />}
  </main>
}
