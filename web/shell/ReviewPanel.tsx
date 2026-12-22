import { useState } from 'react'
import { Check, Send, Undo2 } from 'lucide-react'
import type { useReview } from '../review'
import { when } from './discussion'

type Review = ReturnType<typeof useReview>
const names = (items: { author: string }[]) => [...new Set(items.map(item => item.author))].join('、')

/** What waits to be handed over, for the button in the corner. An editor may hand over what others chose. */
export const unsentIn = ({ canDecide, mine, others, editor }: Review) => canDecide ? mine.length + (editor ? others.length : 0) : 0
/** Handed over and not read yet, so it can still be taken back. */
export const sentIn = ({ canDecide, last, editor }: Review) => canDecide && last && !last.receivedAt && (last.mine || editor) ? last : undefined

/** Hands choices, verdicts and comments to the agent together. */
export function ReviewPanel({ review }: { review: Review }) {
  const { mine, others, talked, last, pending, error, editor } = review
  const [note, write] = useState('')
  const [alone, only] = useState(false)
  const borrowed = editor && others.length > 0, all = borrowed && (!alone || !mine.length)
  const sending = all ? [...mine, ...others] : mine, waiting = sentIn(review)
  return <form className="if-stack if-review" onSubmit={event => {
    event.preventDefault()
    void review.submit(note.trim(), all).then(done => { if (done) write('') })
  }}>
    {error && <p role="alert">{error}</p>}
    {sending.length > 0 ? <>
      <ul>{review.describe(sending).map(item => <li key={item.key}>
        <span>{item.place}</span><strong>{item.change}</strong>
        {item.note && <em>{item.note}</em>}{others.length > 0 && <small>{item.author}</small>}
      </li>)}</ul>
      {talked > 0 && <p>另有 {talked} 条新评论会一起交给助手。</p>}
      {borrowed && mine.length > 0 && <label><input type="checkbox" checked={!alone} onChange={event => only(!event.target.checked)} />包括 {names(others)} 选的 {others.length} 项</label>}
      <textarea className="if-input" rows={2} aria-label="补充说明" placeholder="还想对助手说什么？" maxLength={1000} value={note} onChange={event => write(event.target.value)} />
      <button className="if-primary" disabled={pending}><Send size={15} />提交</button>
    </> : last ? <p role="status">{last.receivedAt ? <Check size={15} /> : <Send size={14} />}
      {last.receivedAt ? last.receivedBy + ' 已收到' : '已提交，等助手读取'}<small>{when(last.receivedAt ?? last.at)}</small></p>
      : <p role="status">没有要提交的内容。</p>}
    {waiting && !sending.length && <button type="button" className="if-secondary" disabled={pending} onClick={() => void review.withdraw(waiting.number)}><Undo2 size={14} />撤回</button>}
  </form>
}
