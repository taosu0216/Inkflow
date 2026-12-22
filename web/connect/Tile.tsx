import type { ReactNode } from 'react'

/** One square of a service, the same whether it is connected yet or not. */
export function Tile({ mark, name, account, expired, busy, page, expanded, press }: {
  mark: ReactNode; name: string; press: () => void
  /** Only where two accounts of one service have to be told apart. */
  account?: string
  expired?: boolean; busy?: boolean; page?: string; expanded?: boolean
}) {
  return <li>
    <button type="button" className="ink-tile" data-page={page} aria-busy={busy} aria-expanded={expanded} onClick={press}>
      <span className="ink-tile-mark">{mark}{expired && <i aria-hidden="true" />}</span>
      <span>{name}</span>
      {account && <small title={account}>{account}</small>}
      {expired && <span className="ink-unseen">需要重新授权</span>}
    </button>
  </li>
}

let keyboard = false
if (typeof window !== 'undefined') {
  addEventListener('keydown', () => keyboard = true, true)
  addEventListener('pointerdown', () => keyboard = false, true)
}
/** Puts the keyboard on something without its ring when the last thing used was the mouse. */
export function focusQuietly(node: HTMLElement | null | undefined) {
  if (!node) return
  if (!keyboard) {
    node.dataset.quiet = ''
    const show = () => { delete node.dataset.quiet }
    node.addEventListener('blur', show, { once: true })
    node.addEventListener('keydown', show, { once: true })
  }
  node.focus({ preventScroll: true })
}
