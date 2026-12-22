import { useState } from 'react'
import { Check, Send, Undo2 } from 'lucide-react'
import type { useReview } from '../review'
import { when } from './discussion'

const names = (items: { author: string }[]) => [...new Set(items.map(item => item.author))].join('、')

/** One press hands choices, verdicts and comments to the agent together. */
export function ReviewBar({ review }: { review: ReturnType<typeof useReview> }) {
  const { mine, others, talked, open, last, pending, error, editor } = review
  const [note, write] = useState('')
  const [adding, add] = useState(false)
  const [wanted, include] = useState(false)
  const [listing, list] = useState(false)
  const fresh = mine.length + talked
  // With nothing of your own to send, the one button sends what others chose.
  const onlyOthers = editor && others.length > 0 && !fresh
  const all = onlyOthers || wanted && editor && others.length > 0
  const ready = fresh > 0 || all
  if (!review.canDecide || !review.used || !fresh && !others.length && !open && !last && !error) return null
  const sending = all ? [...mine, ...others] : mine
  const parts = [open && '还有 ' + open + ' 项等你判断', mine.length && mine.length + ' 项新的选择', talked && talked + ' 条新评论',
    others.length && (!all || onlyOthers) && names(others) + ' 选的 ' + others.length + ' 项还没提交'].filter(Boolean)
  const sent = !fresh && !others.length ? last : undefined
  const withdrawable = !fresh && !wanted && last && !last.receivedAt && (last.mine || editor)
  return <form className="if-review" aria-label="评审" onSubmit={event => {
    event.preventDefault()
    void review.submit(note.trim(), all).then(done => { if (done) { write(''); add(false); include(false) } })
  }}>
    {error && <p role="alert">{error}</p>}
    {sending.length > 0 && <details onToggle={event => list(event.currentTarget.open)}>
      <summary>查看要提交的 {sending.length} 项</summary>
      {listing && <ul>{review.describe(sending).map(item => <li key={item.key}>
        <span>{item.place}</span><strong>{item.change}</strong>
        {item.note && <em>{item.note}</em>}<small>{item.author}</small>
      </li>)}</ul>}
    </details>}
    <div role="status">{sent ? <>{sent.receivedAt ? <Check size={15} /> : <Send size={14} />}
      {sent.receivedAt ? sent.receivedBy + ' 已收到' : '已提交，等助手读取'}
      <small>{when(sent.receivedAt ?? sent.at)}{sent.entries.length > 0 && ' · 含 ' + names(sent.entries) + ' 的 ' + sent.entries.length + ' 项'}{open ? ' · 还有 ' + open + ' 项等你判断' : ''}</small></> : parts.join('，')}</div>
    {editor && others.length > 0 && !onlyOthers && <label><input type="checkbox" checked={wanted} onChange={event => include(event.target.checked)} />
      连 {names(others)} 的 {others.length} 项一起提交</label>}
    {ready && adding && <input autoFocus aria-label="补充说明" placeholder="还想对助手说什么？" maxLength={1000} value={note} onChange={event => write(event.target.value)}
      onKeyDown={event => { if (event.key === 'Escape') { add(false); write('') } }} />}
    {ready && !adding && <button type="button" className="if-quiet" onClick={() => add(true)}>补充说明</button>}
    {ready && <button className="if-primary" disabled={pending || !ready}>提交给助手</button>}
    {withdrawable && <button type="button" className="if-quiet" disabled={pending} onClick={() => void review.withdraw(last.number)}><Undo2 size={14} />撤回</button>}
  </form>
}
