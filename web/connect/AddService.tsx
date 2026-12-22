import { useEffect, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { workspaceApi as api } from '../workspace-api'
import { blank, loadServices, said, useApproval, type Offer, type Step } from './api'
import { ServiceIcon } from './icons'
import './connect.css'

type Props = {
  /** Left out, the component reads them itself. */
  offers?: Offer[]
  /** An account was connected or renewed. */
  done: (id?: string) => void
  /** A service that is connected already was chosen. */
  picked?: (id: string) => void
}

/** A row of services to click, and one box for any other address. Nothing to fill in for the first. */
export function AddService({ offers: given, done, picked }: Props) {
  const [read, keep] = useState<Offer[]>()
  const [busy, work] = useState('')
  const [error, report] = useState('')
  const [address, type] = useState('')
  const [step, ask] = useState<Extract<Step, { state: 'key' | 'preview' }>>()
  const [key, enter] = useState('')
  const [name, rename] = useState('')
  const [filling, fill] = useState<Offer>()
  const [values, set] = useState<Record<string, string>>({})
  const offers = given ?? read

  function finish(id?: string) {
    type('')
    enter('')
    ask(undefined)
    fill(undefined)
    report('')
    done(id)
  }
  const approval = useApproval(finish, report)
  useEffect(() => { if (!given) loadServices().then(found => keep(found.offers), problem => report(said(problem))) }, [!given])

  async function act(label: string, task: () => Promise<void>) {
    work(label)
    report('')
    try { await task() } catch (problem) { report(said(problem)) } finally { work('') }
  }

  function connect(offer: Offer) {
    if (offer.connected && picked) return picked(offer.connected)
    if (offer.sign === 'paste') { set({}); return fill(filling?.service === offer.service ? undefined : offer) }
    const popup = offer.sign === 'approve' ? blank() : undefined
    void act(offer.service, async () => {
      try {
        const next = await api<Step>('services', 'POST', { source: offer.source, service: offer.service })
        if (next.state === 'approve') approval.follow(next, popup)
        else if (next.state === 'connected') finish(next.id)
      } catch (problem) {
        popup?.close()
        throw problem
      }
    })
  }

  function paste(event: FormEvent) {
    event.preventDefault()
    if (!address.trim()) return
    void act('address', async () => {
      const next = await api<Step>('services/address', 'POST', {
        url: address.trim(), key: key.trim() || undefined, name: step?.state === 'preview' ? name.trim() || step.name : undefined,
      })
      if (next.state === 'connected') return finish(next.id)
      if (next.state === 'approve') { ask(undefined); return approval.follow(next) }
      if (next.state === 'preview') rename(next.name)
      ask(next)
    })
  }

  function send(event: FormEvent) {
    event.preventDefault()
    void act(filling!.service, async () => {
      const next = await api<Step>('services', 'POST', { source: filling!.source, service: filling!.service, values })
      if (next.state === 'connected') finish(next.id)
    })
  }

  return <div className="ink-connect">
    {!!offers?.length && <ul className="ink-tiles">
      {offers.map(offer => <li key={offer.service}>
        <button type="button" className="ink-tile" aria-label={offer.connected ? offer.label + '，已连接' : '连接 ' + offer.label}
          aria-busy={busy === offer.service} aria-expanded={offer.sign === 'paste' ? filling?.service === offer.service : undefined} onClick={() => connect(offer)}>
          <span><ServiceIcon service={offer.service} name={offer.label} icon={offer.icon} />{offer.connected && <Check size={12} strokeWidth={3} />}</span>
          {offer.label}
        </button>
      </li>)}
    </ul>}

    {filling && <form className="ink-fields" aria-label={'连接 ' + filling.label} onSubmit={send} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); fill(undefined) } }}>
      {filling.fields?.map((field, index) => <label key={field.name}>
        <span>{field.label}{field.link && <a href={field.link} target="_blank" rel="noreferrer noopener">去哪里拿</a>}</span>
        <input autoFocus={!index} required type={field.secret ? 'password' : 'text'} autoComplete="new-password" spellCheck={false}
          value={values[field.name] ?? ''} onChange={event => set({ ...values, [field.name]: event.target.value })} />
        {field.help && <small>{field.help}</small>}
      </label>)}
      <button type="submit" className="ink-accent" disabled={!!busy}>连接 {filling.label}</button>
    </form>}

    {approval.waiting && <div className="ink-waiting" role="status">
      <p>{approval.waiting.blocked ? '浏览器拦住了授权页。' : '在打开的页面上点同意，这里会自动接上。'}</p>
      <a href={approval.waiting.url} target="_blank" rel="noreferrer noopener">打开授权页</a>
      <button type="button" onClick={approval.cancel}>取消</button>
    </div>}

    <form className="ink-paste" noValidate onSubmit={paste}>
      <div>
        <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
          aria-label="服务地址" placeholder="粘贴服务地址" value={address} onChange={event => { type(event.target.value); ask(undefined); enter(''); report('') }} />
        {!step && <button type="submit" disabled={!address.trim() || busy === 'address'}>{busy === 'address' ? '识别中…' : '连接'}</button>}
      </div>
      {step?.state === 'key' && <>
        <p>{step.message}</p>
        <div>
          <input type="password" autoFocus autoComplete="new-password" aria-label="密钥" placeholder="密钥" value={key} onChange={event => enter(event.target.value)} />
          <button type="submit" disabled={!key.trim() || busy === 'address'}>{busy === 'address' ? '连接中…' : '连接'}</button>
        </div>
      </>}
      {step?.state === 'preview' && <>
        <pre tabIndex={0} aria-label="取到的数据">{step.preview}</pre>
        <div>
          <input autoFocus maxLength={40} aria-label="名称" value={name} onChange={event => rename(event.target.value)} />
          <button type="submit" className="ink-accent" disabled={busy === 'address'}>添加</button>
        </div>
      </>}
    </form>
    {error && <p role="alert">{error}</p>}
  </div>
}
