import { Busy, Rows } from '../../../shell/Wait'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { Room } from '../../../../sdk/client'
import {
  at, columnsOf, labelColumn, leaves, lists, numericColumns, pathName, shape, suggest, suggestColumns, unwrap, type Look,
} from '../../../../src/live'
import { readReviewBlock, type Live } from '../../../../src/review'
import { Pick } from '../../../shell/Pick'
import { workspaceApi as api } from '../../../workspace-api'
import { resolvePeriod } from '../../../../src/connect/agenda'
import { TextCell } from '../data/cells'
import { AgendaForm, agendaLook, agendaTool } from './Agenda'
import { forgetConnections, type Audience, type Catalog, type Operation } from './connections'

type Values = Record<string, string | boolean>
type Fields = NonNullable<Live['fields']>
const views: [Live['view'], string][] = [['table', '表格'], ['value', '单个数字'], ['bar', '柱状图'], ['line', '折线图'], ['text', '文字']]
const intervals: [number, string][] = [[0, '不自动刷新'], [30, '每 30 秒'], [60, '每分钟'], [300, '每 5 分钟'], [3600, '每小时']]
const worded = (words: string[]) => words.map(word => ({ value: word, label: word }))
const hints: Record<string, string> = { number: '数字', boolean: '开或关', json: 'JSON', string: '文字' }

function start(operation: Operation, initial?: Live): Values {
  return Object.fromEntries(Object.entries(operation.inputs).map(([name, rule]) => {
    const old = initial?.connection === operation.id ? initial.input[name] : undefined
    if (rule === 'boolean') return [name, old === true]
    if (old !== undefined) return [name, rule === 'json' ? JSON.stringify(old, null, 2) : String(old)]
    return [name, Array.isArray(rule) && !operation.optional?.includes(name) ? rule[0] : '']
  }))
}

function typed(operation: Operation, values: Values) {
  // What may be left out and was left empty is not sent, so the service uses its own default.
  const sent = Object.entries(operation.inputs).filter(([name, rule]) => !operation.optional?.includes(name) ||
    (rule === 'boolean' ? values[name] === true : !!String(values[name]).trim()))
  return Object.fromEntries(sent.map(([name, rule]) => {
    const value = values[name]
    if (rule === 'boolean') return [name, value === true]
    if (!String(value).trim()) throw Error('请填写「' + name + '」。')
    if (rule === 'number') {
      if (!Number.isFinite(Number(value))) throw Error('「' + name + '」需要填数字。')
      return [name, Number(value)]
    }
    if (rule !== 'json') return [name, value]
    try { return [name, JSON.parse(String(value))] } catch { throw Error('「' + name + '」需要填 JSON，例如 [1, 2] 或 {"a": 1}。') }
  }))
}

const attempt = <T,>(task: () => T) => { try { return task() } catch { return undefined } }

/** What this answer can be shown as, and a sensible choice of data for each way. */
function choices(data: unknown) {
  const all = lists(data), values = leaves(data)
  const drawable = all.filter(list => list.records && numericColumns(at(data, list.path) as unknown[]).length)
  const table = (path?: string): Look => {
    const list = all.find(item => item.path === path) ?? all[0]
    const fields = list?.records ? suggestColumns(at(data, list.path) as unknown[]).map(key => ({ key })) : []
    return { view: 'table', ...list?.path && { path: list.path }, ...fields.length && { fields } }
  }
  const chart = (view: 'bar' | 'line', path?: string): Look => {
    const list = drawable.find(item => item.path === path) ?? drawable[0]
    const rows = at(data, list.path) as unknown[], x = labelColumn(rows)
    return { view, ...list.path && { path: list.path }, fields: [x, ...numericColumns(rows).filter(key => key !== x).slice(0, 3)].map(key => ({ key })) }
  }
  const value = (path?: string): Look => {
    // Keep a single value the author already pointed at. Otherwise a real number beats the length of a list.
    const leaf = values.find(item => item.path === path && !item.count) ?? values.find(item => !item.count && typeof item.value === 'number') ?? values[0]
    return { view: 'value', ...leaf?.path && { path: leaf.path } }
  }
  return {
    all, values, drawable,
    can: { table: all.length > 0 || typeof data === 'object' && data !== null, value: values.length > 0, bar: drawable.length > 0, line: drawable.length > 0, text: true },
    arrange: (view: Live['view'], path?: string): Look => view === 'table' ? table(path) : view === 'value' ? value(path)
      : view === 'text' ? { view, ...typeof at(data, path) === 'string' && path && { path } } : chart(view, path),
  }
}

/** Ticked columns in their original order, each with the name the author gave it. */
function Columns({ legend, keys, chosen, most, change }: { legend: string; keys: string[]; chosen: Fields; most: number; change: (next: Fields) => void }) {
  return <fieldset className="ink-live-columns">
    <legend>{legend}</legend>
    {keys.map(key => {
      const field = chosen.find(item => item.key === key)
      const toggle = () => change(field ? chosen.filter(item => item.key !== key)
        : [...chosen, { key }].sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)))
      return <div key={key}>
        <label><input type="checkbox" checked={!!field} disabled={field ? chosen.length === 1 : chosen.length >= most} onChange={toggle} />{key}</label>
        {field && <TextCell label={key + ' 显示为'} placeholder="改个名字" max={60} value={field.label ?? ''}
          commit={label => change(chosen.map(item => item.key === key ? { key, ...label.trim() && { label } } : item))} />}
      </div>
    })}
  </fieldset>
}

function Display({ data, look, change }: { data: unknown; look: Look; change: (look: Look) => void }) {
  const { all, values, drawable, can, arrange } = choices(data)
  // A single record shows as a table of one row, so its columns can be picked too.
  const target = at(data, look.path), rows = Array.isArray(target) ? target : typeof target === 'object' && target ? [target] : []
  const chart = look.view === 'bar' || look.view === 'line'
  const offered = chart ? drawable : all
  const x = chart ? look.fields?.[0] ?? { key: '' } : { key: '' }
  const columns = columnsOf(rows)
  return <>
    <div className="ink-live-views" role="radiogroup" aria-label="显示方式">
      {views.map(([view, name]) => <button key={view} type="button" role="radio" aria-checked={look.view === view} disabled={!can[view]}
        onClick={() => change(arrange(view, look.path))}>{name}</button>)}
    </div>
    {(look.view === 'table' || chart) && offered.length > 1 && <div className="ink-live-field">用哪一组数据
      <Pick label="用哪一组数据" value={look.path ?? ''} change={path => change(arrange(look.view, path))}
        choices={offered.map(list => ({ value: list.path, label: pathName(list.path) + '（' + list.length + ' 条）' }))} /></div>}
    {look.view === 'table' && columns.length > 0 && <Columns legend="显示哪些列" keys={columns} most={20}
      chosen={look.fields ?? columns.slice(0, 12).map(key => ({ key }))} change={fields => change({ ...look, fields })} />}
    {chart && <>
      <div className="ink-live-field">横轴
        <Pick label="横轴" value={x.key} choices={worded(columns)}
          change={key => change({ ...look, fields: [{ key }, ...(look.fields ?? []).slice(1).filter(field => field.key !== key)] })} /></div>
      <Columns legend="画哪些数字" keys={numericColumns(rows).filter(key => key !== x.key)} most={6}
        chosen={(look.fields ?? []).slice(1)} change={series => change({ ...look, fields: [x, ...series] })} />
    </>}
    {look.view === 'value' && <>
      <div className="ink-live-field">哪一个值
        <Pick label="哪一个值" value={look.path ?? ''} change={path => change({ ...arrange('value', path), ...look.fields && { fields: look.fields } })}
          choices={values.map(leaf => ({ value: leaf.path, label: leaf.label + '：' + String(leaf.value ?? '—') }))} /></div>
      <label>数字旁的说明
        <TextCell label="数字旁的说明" placeholder="例如：待处理订单" max={60} value={look.fields?.[0]?.label ?? ''}
          commit={label => change({ view: 'value', path: look.path, ...label.trim() && { fields: [{ key: look.path || 'value', label }] } })} /></label>
    </>}
    {look.view === 'text' && values.length > 1 && <div className="ink-live-field">显示哪一段
      <Pick label="显示哪一段" value={look.path ?? ''} change={path => change({ view: 'text', ...path && { path } })}
        choices={[{ value: '', label: '整个结果' }, ...values.filter(leaf => leaf.path && typeof at(data, leaf.path) === 'string').map(leaf => ({ value: leaf.path, label: leaf.label }))]} /></div>}
  </>
}

function Who({ operation, catalog, value, change }: { operation: Operation; catalog: Catalog; value: Audience; change: (value: Audience) => void }) {
  const shared = !!operation.workspace, editor = catalog.role === 'owner' || catalog.role === 'edit'
  const publisher = editor && (operation.owned || catalog.role === 'owner')
  const options: [Audience, string, boolean][] = [
    ['personal', '仅我', !shared],
    ['team', '空间成员', shared && (editor || operation.linked === 'team')],
    ['public', '所有读者', shared && (publisher || operation.linked === 'public')],
  ]
  return <fieldset className="ink-live-who">
    <legend>谁能看到数据</legend>
    {options.map(([audience, name, allowed]) => <label key={audience}>
      <input type="radio" name="audience" checked={value === audience} disabled={!allowed} onChange={() => change(audience)} />{name}
    </label>)}
    <p>{!shared ? operation.account ? '这是你自己连的账号，只有你能看到数据。要让别人看到，请在「连接器」里打开「给空间成员也用」。'
        : '这是你的个人连接器，只有你能看到数据。要让别人看到，请添加一个空间成员可用的操作。'
      : value === 'public' ? '发布后，打开公开链接的任何人不用登录就能看到这份数据，数据用的是这个连接器的账户。'
      : operation.linked === 'public' ? '会收回读者的访问。这件作品里用这个操作的内容都一起改。'
      : '空间成员打开文档时能看到数据。公开页的读者看不到。'}</p>
  </fieldset>
}

const failure = (problem: unknown) => {
  const status = (problem as { status?: number }).status
  return status === 502 ? '外部服务没有返回可用结果。请检查填的内容，或稍后再试。' : status === 400 ? '这个操作不接受填的内容。' : (problem as Error).message
}

/** A real answer from the service, which decides what can be shown. */
async function ask(operation: Operation, input: Record<string, unknown>) {
  return unwrap(await api('connections/' + operation.id + '/invoke', 'POST', { input: agendaTool(operation) ? resolvePeriod(input) : input }), operation.method)
}

async function allow(room: Room, operation: string, audience: Audience) {
  try { await api('rooms/' + room.id + '/links', 'POST', { connection: operation, audience }, room) } catch (problem) {
    throw Error((problem as { status?: number }).status === 403 ? '你不能给这件作品授权这个操作。请让空间里能编辑的人来插入。' : (problem as Error).message)
  }
  forgetConnections()
}

/** What an operation needs before it can run. */
function Inputs({ operation, values, fill }: { operation: Operation; values: Values; fill: (values: Values) => void }) {
  return <>{Object.entries(operation.inputs).map(([key, rule]) => rule === 'boolean'
    ? <label key={key} className="ink-live-switch"><input type="checkbox" checked={values[key] === true} onChange={event => fill({ ...values, [key]: event.target.checked })} />{key}</label>
    : Array.isArray(rule) ? <div key={key} className="ink-live-field"><span>{key}{operation.optional?.includes(key) && <em>可不填</em>}</span>
      <Pick label={key} value={String(values[key])} change={value => fill({ ...values, [key]: value })}
        choices={operation.optional?.includes(key) ? [{ value: '', label: '不限' }, ...worded(rule)] : worded(rule)} /></div>
    : <label key={key}><span>{key}{rule !== 'string' && <em>{hints[rule]}</em>}{operation.optional?.includes(key) && <em>可不填</em>}</span>
      {rule === 'json' ? <textarea spellCheck={false} value={String(values[key])} onChange={event => fill({ ...values, [key]: event.target.value })} />
        : <input inputMode={rule === 'number' ? 'decimal' : undefined} value={String(values[key])} onChange={event => fill({ ...values, [key]: event.target.value })} />}
    </label>)}</>
}

/** Only asks what cannot be guessed. How it looks and who sees it are changed on the block itself. */
export function Connect({ room, catalog, operation, initial, reload, done, close }: {
  room: Room; catalog: Catalog; operation: Operation; initial?: Live; reload: () => Promise<void>; done: (block: Live) => void; close: () => void
}) {
  const tool = agendaTool(operation)
  const [values, fill] = useState(() => start(operation, initial))
  const [chosen, choose] = useState<Record<string, unknown> | undefined>(() => tool && initial?.connection === operation.id ? initial.input : undefined)
  const [accepted, accept] = useState(false)
  const [busy, work] = useState(false)
  const [error, report] = useState('')
  const manager = operation.owned || catalog.role === 'owner'
  const blocked = operation.live === 'confirm' && !(manager && accepted)
  const plain = operation.live === 'yes' && (tool === 'list_calendars' || !Object.keys(operation.inputs).length)

  async function place() {
    let input: Record<string, unknown>
    try {
      if (tool && !plain && !chosen) throw Error(tool === 'search_events' ? '请填写关键词。' : '还没有读到日历，请稍等再试。')
      input = plain ? {} : tool ? chosen! : typed(operation, values)
    } catch (problem) { report((problem as Error).message); return }
    work(true)
    report('')
    try {
      if (operation.live === 'confirm') {
        await api('connections/' + operation.id, 'PATCH', { reads: true })
        forgetConnections()
        await reload()
      }
      const answer = await ask(operation, input), look = tool ? agendaLook(tool) : suggest(answer)
      const block = readReviewBlock({
        type: 'live', id: initial?.id ?? 'live-' + Math.random().toString(36).slice(2, 8), connection: operation.id, input,
        ...look, title: initial?.title ?? (operation.title || operation.description || operation.name).slice(0, 120), ...initial?.every && { every: initial.every },
      }) as Live
      await allow(room, operation.id, operation.linked ?? (operation.workspace ? 'team' : 'personal'))
      done(block)
    } catch (problem) {
      report(failure(problem))
      work(false)
    }
  }
  // Nothing to decide, so choosing the operation was enough.
  useEffect(() => { if (plain) void place() }, [])

  return <form className="ink-live-inputs" noValidate onSubmit={(event: FormEvent) => { event.preventDefault(); void place() }}>
    <p className="ink-live-chosen"><strong>{operation.title || operation.description || operation.name}</strong>
      {operation.account && <small>{operation.service} · {operation.note ?? operation.description}</small>}</p>
    {operation.live === 'confirm' && <div className="ink-live-warning">
      <p>这个操作是{operation.method === 'MCP' ? '一个远程工具' : '用 POST 发送的'}，可能会改动数据。放进文档后，打开文档就会自动调用它。</p>
      {manager ? <label><input type="checkbox" checked={accepted} onChange={event => accept(event.target.checked)} />我确认这个操作只查询数据，不会改动任何东西。</label>
        : <p>只有添加它的人或空间所有者能确认它只查询。请让他们先插入一次。</p>}
    </div>}
    {tool ? !plain && <AgendaForm tool={tool} operation={operation} catalog={catalog} input={chosen} read={ask} change={choose} />
      : <Inputs operation={operation} values={values} fill={fill} />}
    {plain && !error && <Rows label="正在取数据" shape="lines" count={3} />}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" onClick={close}>取消</button><button type="submit" disabled={busy || blocked}><Busy on={busy}>插入</Busy></button></footer>
  </form>
}

/** Opens under the block's heading. Each choice shows on the block at once. */
export function Settings({ room, catalog, operation, block, reload, change, replace }: {
  room: Room; catalog: Catalog; operation: Operation; block: Live; reload: () => Promise<void>
  change: (patch: Partial<Live>) => void; replace: () => void
}) {
  const [values, fill] = useState(() => start(operation, block))
  const [data, receive] = useState<{ value: unknown }>()
  const [error, report] = useState('')
  const [widening, widen] = useState(false)
  const runs = operation.live === 'yes', tool = agendaTool(operation)
  const [wanted, want] = useState<Record<string, unknown> | undefined>(block.input)
  const fetchData = useCallback(async (input: Record<string, unknown>) => {
    report('')
    try {
      const value = await ask(operation, input)
      receive({ value })
      return { value }
    } catch (problem) { report(failure(problem)) }
  }, [operation.id])
  useEffect(() => { if (runs && !tool) void fetchData(block.input) }, [])
  const look: Look = { view: block.view, path: block.path, fields: block.fields }
  const show = (next: Look) => change({ view: next.view, path: next.path, fields: next.fields })
  const shaped = data && shape(data.value, look)

  async function refetch(event: FormEvent) {
    event.preventDefault()
    let input: Record<string, unknown>
    try { input = typed(operation, values) } catch (problem) { report((problem as Error).message); return }
    const answer = await fetchData(input)
    if (answer) change({ input, ...'problem' in shape(answer.value, look) ? suggest(answer.value) : {} })
  }
  function grant(audience: Audience) {
    widen(false)
    report('')
    allow(room, operation.id, audience).then(reload, problem => report((problem as Error).message))
  }

  return <div className="ink-live-settings" role="group" aria-label="连接器设置">
    {data && <Display data={data.value} look={look} change={show} />}
    {shaped && 'problem' in shaped && <p role="alert">{shaped.problem}</p>}
    {tool && tool !== 'list_calendars' && <form className="ink-live-inputs" noValidate onSubmit={event => { event.preventDefault(); if (wanted) change({ input: wanted, ...agendaLook(tool), fields: undefined }) }}>
      <AgendaForm tool={tool} operation={operation} catalog={catalog} input={block.input} read={ask}
        change={input => { want(input); if (input && tool !== 'search_events') change({ input, ...agendaLook(tool), fields: undefined }) }} />
      {tool === 'search_events' && <button type="submit" className="ink-live-fetch" disabled={!runs || !wanted}>重新取数据</button>}
    </form>}
    {!tool && Object.keys(operation.inputs).length > 0 && <form className="ink-live-inputs" noValidate onSubmit={refetch}>
      <Inputs operation={operation} values={values} fill={fill} />
      <button type="submit" className="ink-live-fetch" disabled={!runs}>重新取数据</button>
    </form>}
    <div className="ink-live-field">自动刷新
      <Pick label="自动刷新" value={String(block.every ?? 0)} change={seconds => change({ every: Number(seconds) || undefined })}
        choices={intervals.concat(intervals.some(([seconds]) => seconds === (block.every ?? 0)) ? [] : [[block.every!, '每 ' + block.every + ' 秒']]).map(([seconds, label]) => ({ value: String(seconds), label }))} /></div>
    <Who operation={operation} catalog={catalog} value={widening ? 'public' : operation.linked ?? (operation.workspace ? 'team' : 'personal')}
      change={audience => { if (audience === 'public' && operation.linked !== 'public') widen(true); else grant(audience) }} />
    {widening && <div className="ink-live-warning">
      <p>打开公开链接的任何人不用登录就能看到这份数据。</p>
      <div><button type="button" onClick={() => grant('public')}>确认向所有读者开放</button><button type="button" onClick={() => widen(false)}>取消</button></div>
    </div>}
    {error && <p role="alert">{error}</p>}
    <button type="button" className="ink-live-back" onClick={replace}>换一个操作</button>
  </div>
}
