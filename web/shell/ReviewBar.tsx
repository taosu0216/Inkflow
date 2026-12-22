import { useEffect, useState } from 'react'
import { Check, Send, Undo2 } from 'lucide-react'
import type { useReview } from '../review'
import { when } from './discussion'

const names = (items: { author: string }[]) => [...new Set(items.map(item => item.author))].join('、')

/** How long the word that it was sent stays, with the way to take it back. */
const shown = 8000

/** One press hands choices, verdicts and comments to the agent together. The bar is there only while
 * something of your own waits to be sent, so it never covers the page for anyone else. */
export function ReviewBar({ review }: { review: ReturnType<typeof useReview> }) {
  const { mine, others, talked, last, pending, error, editor } = review
  const [note, write] = useState('')
  const [adding, add] = useState(false)
  const [wanted, include] = useState(false)
  const [listing, list] = useState(false)
  const [justSent, say] = useState(false)
  useEffect(() => {
    if (!justSent) return
    const timer = setTimeout(() => say(false), shown)
    return () => clearTimeout(timer)
  }, [justSent, last?.receivedAt])
  const sent = justSent && !mine.length ? last : undefined
  if (!review.canDecide || !mine.length && !sent && !error) return null
  const all = wanted && editor && others.length > 0
  const sending = all ? [...mine, ...others] : mine
  const parts = [mine.length && mine.length + ' 项新的选择', talked && talked + ' 条新评论',
    others.length && !all && names(others) + ' 选的 ' + others.length + ' 项还没提交'].filter(Boolean)
  const withdrawable = sent && !sent.receivedAt && (sent.mine || editor)
  return <form className="if-review" aria-label="评审" onSubmit={event => {
    event.preventDefault()
    void review.submit(note.trim(), all).then(done => { if (done) { write(''); add(false); include(false); say(true) } })
  }}>
    {error && <p role="alert">{error}</p>}
    {mine.length > 0 && <details onToggle={event => list(event.currentTarget.open)}>
      <summary>查看要提交的 {sending.length} 项</summary>
      {listing && <ul>{review.describe(sending).map(item => <li key={item.key}>
        <span>{item.place}</span><strong>{item.change}</strong>
        {item.note && <em>{item.note}</em>}<small>{item.author}</small>
      </li>)}</ul>}
    </details>}
    <div role="status">{sent ? <>{sent.receivedAt ? <Check size={15} /> : <Send size={14} />}
      {sent.receivedAt ? sent.receivedBy + ' 已收到' : '已提交，等助手读取'}
      <small>{when(sent.receivedAt ?? sent.at)}{sent.entries.length > 0 && ' · 含 ' + names(sent.entries) + ' 的 ' + sent.entries.length + ' 项'}</small></> : parts.join('，')}</div>
    {mine.length > 0 && <>
      {editor && others.length > 0 && <label><input type="checkbox" checked={wanted} onChange={event => include(event.target.checked)} />
        连 {names(others)} 的 {others.length} 项一起提交</label>}
      {adding ? <input autoFocus aria-label="补充说明" placeholder="还想对助手说什么？" maxLength={1000} value={note} onChange={event => write(event.target.value)}
        onKeyDown={event => { if (event.key === 'Escape') { add(false); write('') } }} />
        : <button type="button" className="if-quiet" onClick={() => add(true)}>补充说明</button>}
      <button className="if-primary" disabled={pending}>提交给助手</button>
    </>}
    {withdrawable && <button type="button" className="if-quiet" disabled={pending} onClick={() => { say(false); void review.withdraw(sent.number) }}><Undo2 size={14} />撤回</button>}
  </form>
}
