import { useState } from 'react'

export function Link({ label, url, secret }: { label: string; url: string; secret?: boolean }) {
  const [copied, mark] = useState(false)
  const [bare, uncover] = useState(!secret)
  return <div className="is-link">
    <input className="if-input" aria-label={label} readOnly type={bare ? 'text' : 'password'} value={url} onFocus={event => event.target.select()} />
    <button type="button" className="if-primary" onClick={() => navigator.clipboard.writeText(url).then(() => mark(true), () => uncover(true))}>{copied ? '已复制' : '复制'}</button>
  </div>
}
