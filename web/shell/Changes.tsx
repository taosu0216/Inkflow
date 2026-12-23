import { Rows } from './Wait'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Close from 'kubai-icons-react/line/icons/x'
import { describeNative } from '../../src/native'
import type { NativeEdit } from '../../src/native'
import type { Project } from '../../src/domain'
import { RequestError } from '../../src/errors'
import { client, messageFor, type StudioProps } from '../session'
import { DocumentContext } from '../native/doc/blocks'
import { Photo } from '../native/doc/Photo'
import { alreadyUndone, compare, movable, spell, turn, type Block, type Piece, type Unit } from './compare'

const names: Record<string, string> = { table: '表格', image: '图片', file: '文件', records: '数据表', chart: '图表', stats: '数字卡片', calendar: '日历', gallery: '方案对比', check: '验收项', poll: '投票', embed: '网页片段', code: '代码', callout: '提示框', quote: '引用', live: '连接器数据', divider: '分隔线', notes: '演讲者备注' }
const blocksOf = (project: Project) => (describeNative(project) as { blocks?: Block[] }).blocks ?? []

/** What one version changed in a document, block by block. Each change can be taken back by itself. */
export default function Changes({ session, from, to, by, close }: { session: StudioProps; from: number; to: number; by: string; close: () => void }) {
  const room = session.room!
  const [state, show] = useState<{ pieces: Piece[]; title?: [string, string]; undone: ReadonlySet<Unit>; now: Block[] }>()
  const [error, report] = useState(''), [busy, wait] = useState(false)
  const working = useRef(false), exit = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let current = true
    Promise.all([client.version(room, from), client.version(room, to), client.read(room)]).then(([old, next, live]) => {
      if (!current) return
      const pieces = compare(blocksOf(old), blocksOf(next)), now = blocksOf(live.draft)
      show({ pieces, now, undone: alreadyUndone(pieces, now), ...old.title !== next.title && { title: [old.title, next.title] } })
    }).catch(error => { if (current) report(messageFor(error)) })
    return () => { current = false }
  }, [room, from, to])
  // Someone may go on writing while this is open.
  useEffect(() => {
    if (!state || working.current) return
    let current = true
    client.read(room).then(({ draft }) => { if (current && !working.current) show(old => old && { ...old, now: blocksOf(draft) }) }).catch(() => {})
    return () => { current = false }
  }, [session.revision])
  useEffect(() => { exit.current?.focus({ preventScroll: true }) }, [])

  async function take(unit: Unit) {
    if (!state || working.current) return
    working.current = true
    wait(true)
    report('')
    try {
      for (let attempt = 0; ; attempt++) {
        const live = await client.read(room), edit = turn(state.pieces, state.undone, unit, blocksOf(live.draft))
        if (!edit) { show({ ...state, now: blocksOf(live.draft) }); report('这一处刚刚被改过，没有动它。'); break }
        try { await client.patchComposition(room, [edit as NativeEdit], live.revision) } catch (error) {
          // Someone saved in between. Look again at where things stand.
          if (attempt < 2 && error instanceof RequestError && error.status === 409) continue
          throw error
        }
        const undone = new Set(state.undone)
        if (!undone.delete(unit)) undone.add(unit)
        show({ ...state, undone, now: blocksOf((await client.read(room)).draft) })
        break
      }
    } catch (error) { report(messageFor(error)) } finally { working.current = false; wait(false) }
  }

  const units = useMemo(() => state?.pieces.flatMap(piece => 'unit' in piece ? [piece.unit] : []) ?? [], [state?.pieces])
  const free = useMemo(() => state && movable(state.pieces, state.undone, state.now), [state])
  const lines = useMemo(() => new Map(units.map(unit => [unit, spell(unit)])), [units])
  const picture = (block?: Block) => block?.type === 'image' && <Photo src={block.src} alt={block.alt} />
  const ready = session.access === 'edit' && !session.conflict
  return createPortal(<div className="if-ui if-history" role="dialog" aria-label={'版本 ' + to + ' 的改动'} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close() } }}>
    <header className="if-head">
      <h2>{units.length ? '改了 ' + units.length + ' 处' : '改动'}<small>{by}</small></h2>
      <button ref={exit} className="if-secondary" onClick={close}><Close trigger="auto" size={17} />关闭</button>
    </header>
    <div className="if-history-body if-changes"><div>
      {error && <p role="alert">{error}</p>}
      {!state && !error && <Rows label="正在比较" shape="lines" count={6} />}
      {state?.title && <p className="if-change-title">标题从「{state.title[0]}」改成「{state.title[1]}」</p>}
      {state && !units.length && !state.title && <p>正文没有变化。</p>}
      <DocumentContext.Provider value={{ room, editing: false, dark: false }}>{units.map((unit, index) => {
        const { before, after, under } = unit, undone = state!.undone.has(unit), type = names[(after ?? before)!.type], words = lines.get(unit)!
        const swapped = before?.type === 'image' && after?.type === 'image' && before.src !== after.src
        return <section key={index}>
          {under && under !== units[index - 1]?.under && <h3>{under}</h3>}
          <article data-undone={undone || undefined} data-kind={!before ? 'in' : !after ? 'out' : undefined}>
            {type && <small>{type}</small>}
            <div>
              {words.slice(0, 40).map((words, index) => <p key={index}>{words.map((word, index) => word.mark === 'out' ? <del key={index}>{word.text}</del> : word.mark === 'in' ? <ins key={index}>{word.text}</ins> : word.text)}</p>)}
              {words.length > 40 && <p>还有 {words.length - 40} 行</p>}
              {(swapped || !before || !after) && <span className="if-change-pictures">{picture(before)}{picture(after)}</span>}
              {!words.length && !swapped && before && after && <p>文字没变，只改了格式或设置。</p>}
              {!words.length && (!before || !after) && (after ?? before)!.type !== 'image' && <p>{before ? '删掉了' : '加了'}{type ?? '一个空行'}</p>}
            </div>
            {ready && (free!.has(unit) ? <button type="button" className="if-quiet" disabled={busy} onClick={() => void take(unit)}>{undone ? '放回' : '撤回'}</button> : <em>后来又改过</em>)}
          </article>
        </section>
      })}</DocumentContext.Provider>
    </div></div>
  </div>, document.body)
}
