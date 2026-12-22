import { useState } from 'react'
import { Check, Send, Undo2 } from 'lucide-react'
import type { useReview } from '../review'
import { when } from './discussion'

/** One press hands every choice, verdict and comment to the agent together. */
export function ReviewBar({ review }: { review: ReturnType<typeof useReview> }) {
  const { unsent, talked, open, last, pending, error } = review
  const [note, write] = useState('')
  const [adding, add] = useState(false)
  const fresh = unsent.length + talked
  if (!review.canDecide || !review.used || !fresh && !open && !last && !error) return null
  const parts = [open && '还有 ' + open + ' 项等你判断', unsent.length && unsent.length + ' 项新的选择', talked && talked + ' 条新评论'].filter(Boolean)
  return <form className="if-review" aria-label="评审" onSubmit={event => {
    event.preventDefault()
    void review.submit(note.trim()).then(sent => { if (sent) { write(''); add(false) } })
  }}>
    {error && <p role="alert">{error}</p>}
    <div role="status">{fresh ? parts.join('，') : last ? <>{last.receivedAt ? <Check size={15} /> : <Send size={14} />}
      {last.receivedAt ? last.receivedBy + ' 已收到' : '已提交，等助手读取'}<small>{when(last.receivedAt ?? last.at)}{open ? ' · 还有 ' + open + ' 项等你判断' : ''}</small></> : parts.join('，')}</div>
    {fresh > 0 && adding && <input autoFocus aria-label="补充说明" placeholder="还想对助手说什么？" maxLength={1000} value={note} onChange={event => write(event.target.value)} />}
    {fresh > 0 && !adding && <button type="button" className="if-quiet" onClick={() => add(true)}>补充说明</button>}
    {fresh > 0 && <button className="if-primary" disabled={pending}>提交给助手</button>}
    {!fresh && last && !last.receivedAt && <button type="button" className="if-quiet" disabled={pending} onClick={() => void review.withdraw(last.number)}><Undo2 size={14} />撤回</button>}
  </form>
}
