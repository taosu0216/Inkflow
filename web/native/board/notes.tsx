import type { RoomComment } from '../../../src/room/types'
import { parseAnchor } from '../../shell/anchors'
import { bounds, toScreen, type View } from '../geometry'
import { agentLogo } from '../logos'
import { tint } from '../mark'
import type { BoardShape } from '../model'

/** Where people are talking. A mark stands outside the top corner of its shape and moves with it. */
export function Notes({ threads, shapes, epoch, view, width, height, open }: {
  threads: RoomComment[]; shapes: BoardShape[]; epoch: string; view: View; width: number; height: number; open: (id: string) => void
}) {
  const marks = new Map<string, { x: number; y: number; shape: boolean; talk: RoomComment[] }>()
  for (const thread of threads) {
    const anchor = parseAnchor(thread.anchor)
    if (anchor?.kind !== 'board' || anchor.epoch !== epoch) continue
    const shape = anchor.id ? shapes.find(s => s.id === anchor.id) : undefined
    if (anchor.id && !shape) continue
    const box = shape && bounds([shape])
    const spot = toScreen(box ? { x: box.x + box.w, y: box.y } : { x: anchor.x + (anchor.w ?? 0), y: anchor.y }, view)
    // Threads on one shape share a mark.
    const key = anchor.id ?? thread.id
    const mark = marks.get(key) ?? { ...spot, shape: !!shape, talk: [] }
    mark.talk.push(thread)
    marks.set(key, mark)
  }
  return <>{[...marks].map(([key, { x, y, shape, talk }]) => {
    if (x < -40 || y < -40 || x > width + 40 || y > height + 40) return null
    const { id, author, agent } = talk[talk.length - 1], logo = agent ? agentLogo(author) : undefined
    const label = author + ' 的评论' + (talk.length > 1 ? '，共 ' + talk.length + ' 条' : '')
    return <button key={key} type="button" className={'ink-comment-mark' + (shape ? ' is-on-shape' : '')} style={{ left: x, top: y }}
      title={label} aria-label={'打开 ' + label} onPointerDown={e => e.stopPropagation()} onClick={() => open(id)}>
      {logo ? <img className="ink-logo" src={logo} alt="" /> : <b style={{ background: tint(author) }}>{Array.from(author)[0]}</b>}
      {talk.length > 1 && <i>{talk.length}</i>}
    </button>
  })}</>
}
