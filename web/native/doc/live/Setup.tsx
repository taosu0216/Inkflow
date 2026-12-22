import { useEffect, useState, type FormEvent } from 'react'
import type { Room } from '../../../../sdk/client'
import {
  at, columnsOf, labelColumn, leaves, lists, numericColumns, pathName, shape, suggest, suggestColumns, unwrap, type Look,
} from '../../../../src/live'
import { readReviewBlock, type Live } from '../../../../src/review'
import { workspaceApi as api } from '../../../workspace-api'
import { forgetConnections, type Audience, type Catalog, type Operation } from './connections'
import { ShownView } from './Shown'

type Values = Record<string, string | boolean>
type Fields = NonNullable<Live['fields']>
const views: [Live['view'], string][] = [['table', '表格'], ['value', '单个数字'], ['bar', '柱状图'], ['line', '折线图'], ['text', '文字']]
const intervals: [number, string][] = [[0, '不自动刷新'], [30, '每 30 秒'], [60, '每分钟'], [300, '每 5 分钟'], [3600, '每小时']]
const hints: Record<string, string> = { number: '数字', boolean: '开或关', json: 'JSON', string: '文字' }

function start(operation: Operation, initial?: Live): Values {
  return Object.fromEntries(Object.entries(operation.inputs).map(([name, rule]) => {
    const old = initial?.connection === operation.id ? initial.input[name] : undefined
    if (rule === 'boolean') return [name, old === true]
    if (old !== undefined) return [name, rule === 'json' ? JSON.stringify(old, null, 2) : String(old)]
    return [name, Array.isArray(rule) ? rule[0] : '']
  }))
}

function typed(operation: Operation, values: Values) {
  return Object.fromEntries(Object.entries(operation.inputs).map(([name, rule]) => {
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
        {field && <input aria-label={key + ' 显示为'} placeholder="改个名字" maxLength={60} value={field.label ?? ''}
          onChange={event => change(chosen.map(item => item.key === key ? { key, ...event.target.value && { label: event.target.value } } : item))} />}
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
    {(look.view === 'table' || chart) && offered.length > 1 && <label>用哪一组数据
      <select value={look.path ?? ''} onChange={event => change(arrange(look.view, event.target.value))}>
        {offered.map(list => <option key={list.path} value={list.path}>{pathName(list.path)}（{list.length} 条）</option>)}
      </select></label>}
    {look.view === 'table' && columns.length > 0 && <Columns legend="显示哪些列" keys={columns} most={20}
      chosen={look.fields ?? columns.slice(0, 12).map(key => ({ key }))} change={fields => change({ ...look, fields })} />}
    {chart && <>
      <label>横轴
        <select value={x.key} onChange={event => change({ ...look, fields: [{ key: event.target.value },
          ...(look.fields ?? []).slice(1).filter(field => field.key !== event.target.value)] })}>
          {columns.map(key => <option key={key}>{key}</option>)}
        </select></label>
      <Columns legend="画哪些数字" keys={numericColumns(rows).filter(key => key !== x.key)} most={6}
        chosen={(look.fields ?? []).slice(1)} change={series => change({ ...look, fields: [x, ...series] })} />
    </>}
    {look.view === 'value' && <>
      <label>哪一个值
        <select value={look.path ?? ''} onChange={event => change({ ...arrange('value', event.target.value), ...look.fields && { fields: look.fields } })}>
          {values.map(leaf => <option key={leaf.path} value={leaf.path}>{leaf.label}：{String(leaf.value ?? '—')}</option>)}
        </select></label>
      <label>数字旁的说明
        <input maxLength={60} placeholder="例如：待处理订单" value={look.fields?.[0]?.label ?? ''}
          onChange={event => change({ view: 'value', path: look.path, ...event.target.value && { fields: [{ key: look.path || 'value', label: event.target.value }] } })} /></label>
    </>}
    {look.view === 'text' && values.length > 1 && <label>显示哪一段
      <select value={look.path ?? ''} onChange={event => change({ view: 'text', ...event.target.value && { path: event.target.value } })}>
        <option value="">整个结果</option>
        {values.filter(leaf => leaf.path && typeof at(data, leaf.path) === 'string').map(leaf => <option key={leaf.path} value={leaf.path}>{leaf.label}</option>)}
      </select></label>}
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
    <p>{!shared ? '这是你的个人连接器，只有你能看到数据。要让别人看到，请添加一个空间成员可用的操作。'
      : value === 'public' ? '发布后，打开公开链接的任何人不用登录就能看到这份数据，数据用的是这个连接器的账户。'
      : operation.linked === 'public' ? '会收回读者的访问。这件作品里用这个操作的内容都一起改。'
      : '空间成员打开文档时能看到数据。公开页的读者看不到。'}</p>
  </fieldset>
}

export function Setup({ room, catalog, operation, initial, reload, done, close }: {
  room: Room; catalog: Catalog; operation: Operation; initial?: Live; reload: () => Promise<void>; done: (data: string) => void; close: () => void
}) {
  const same = initial?.connection === operation.id ? initial : undefined
  const [values, fill] = useState(() => start(operation, initial))
  const [accepted, accept] = useState(false)
  const [result, receive] = useState<{ data: unknown; sent: string }>()
  const [look, change] = useState<Look | undefined>(same && { view: same.view, path: same.path, fields: same.fields })
  const [title, name] = useState(initial ? initial.title ?? '' : (operation.description || operation.name).slice(0, 120))
  const [every, repeat] = useState(initial?.every ?? 0)
  const [audience, allow] = useState<Audience>(operation.linked ?? (operation.workspace ? 'team' : 'personal'))
  const [agreed, agree] = useState(false)
  const [busy, work] = useState(false)
  const [error, report] = useState('')
  const manager = operation.owned || catalog.role === 'owner'
  const blocked = operation.live === 'confirm' && !(manager && accepted)
  const input = attempt(() => typed(operation, values))
  const stale = !!result && JSON.stringify(input) !== result.sent
  const shown = result && look ? shape(result.data, look) : undefined
  const exposing = audience === 'public' && operation.linked !== 'public'

  async function fetchData() {
    let sent: Record<string, unknown>
    try { sent = typed(operation, values) } catch (problem) { report((problem as Error).message); return }
    work(true)
    report('')
    try {
      if (operation.live === 'confirm') {
        await api('connections/' + operation.id, 'PATCH', { reads: true })
        forgetConnections()
        await reload()
      }
      const data = unwrap(await api('connections/' + operation.id + '/invoke', 'POST', { input: sent }), operation.method)
      receive({ data, sent: JSON.stringify(sent) })
      change(old => old && !('problem' in shape(data, old)) ? old : suggest(data))
    } catch (problem) {
      const status = (problem as { status?: number }).status
      report(status === 502 ? '外部服务没有返回可用结果。请检查填的内容，或稍后再试。'
        : status === 400 ? '这个操作不接受填的内容。' : (problem as Error).message)
    } finally { work(false) }
  }
  // Nothing to fill in, or settings being reopened: show the answer without another click.
  useEffect(() => { if (operation.live === 'yes' && (same || !Object.keys(operation.inputs).length)) void fetchData() }, [])

  async function place(event: FormEvent) {
    event.preventDefault()
    if (!result || !look) return
    work(true)
    report('')
    try {
      const fields = look.fields?.map(({ key, label }) => ({ key, ...label?.trim() && { label: label.trim() } }))
      const { type: _, ...data } = readReviewBlock({
        type: 'live', id: initial?.id ?? 'live-' + Math.random().toString(36).slice(2, 8), connection: operation.id,
        input: JSON.parse(result.sent), view: look.view, ...title.trim() && { title: title.trim() },
        ...look.path && { path: look.path }, ...fields?.length && { fields }, ...every && { every },
      })
      if (audience !== operation.linked) {
        await api('rooms/' + room.id + '/links', 'POST', { connection: operation.id, audience }, room)
        forgetConnections()
      }
      done(JSON.stringify(data))
    } catch (problem) {
      report((problem as { status?: number }).status === 403 ? '你不能给这件作品授权这个操作。请让空间里能编辑的人来插入。' : (problem as Error).message)
      work(false)
    }
  }

  return <>
    <p className="ink-live-chosen"><strong>{operation.description || operation.name}</strong>
      <small>{operation.name} · {operation.service} · {operation.workspace ? '空间' : '个人'}</small></p>
    {operation.live === 'confirm' && <div className="ink-live-warning">
      <p>这个操作是{operation.method === 'MCP' ? '一个远程工具' : '用 POST 发送的'}，可能会改动数据。做成实时数据后，打开文档就会自动调用它。</p>
      {manager ? <label><input type="checkbox" checked={accepted} onChange={event => accept(event.target.checked)} />我确认这个操作只查询数据，不会改动任何东西。</label>
        : <p>只有添加它的人或空间所有者能确认它只查询。请让他们先插入一次。</p>}
    </div>}
    <form className="ink-live-inputs" noValidate onSubmit={event => { event.preventDefault(); void fetchData() }}>
      {Object.entries(operation.inputs).map(([key, rule]) => rule === 'boolean'
        ? <label key={key} className="ink-live-switch"><input type="checkbox" checked={values[key] === true} onChange={event => fill({ ...values, [key]: event.target.checked })} />{key}</label>
        : <label key={key}><span>{key}<em>必填{Array.isArray(rule) ? '' : ' · ' + hints[rule]}</em></span>
          {Array.isArray(rule) ? <select value={String(values[key])} onChange={event => fill({ ...values, [key]: event.target.value })}>{rule.map(option => <option key={option}>{option}</option>)}</select>
            : rule === 'json' ? <textarea spellCheck={false} value={String(values[key])} onChange={event => fill({ ...values, [key]: event.target.value })} />
            : <input inputMode={rule === 'number' ? 'decimal' : undefined} value={String(values[key])} onChange={event => fill({ ...values, [key]: event.target.value })} />}
        </label>)}
      <button type="submit" className="ink-live-fetch" disabled={busy || blocked}>{busy ? '正在取…' : result ? '重新取数据' : '取数据'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {result && look && <form className="ink-live-options" onSubmit={place}>
      <Display data={result.data} look={look} change={change} />
      <section className="ink-live-preview" aria-label="预览">
        {stale && <p role="status">填的内容改过了，请重新取数据。</p>}
        {!shown ? null : 'problem' in shown ? <p role="alert">{shown.problem}</p> : <ShownView shown={shown} id="live-preview" />}
      </section>
      <label>标题<input maxLength={120} value={title} onChange={event => name(event.target.value)} /></label>
      <label>自动刷新
        <select value={every} onChange={event => repeat(Number(event.target.value))}>
          {intervals.concat(intervals.some(([seconds]) => seconds === every) ? [] : [[every, '每 ' + every + ' 秒']]).map(([seconds, text]) => <option key={seconds} value={seconds}>{text}</option>)}
        </select></label>
      <Who operation={operation} catalog={catalog} value={audience} change={value => { allow(value); agree(false) }} />
      {exposing && <label className="ink-live-switch"><input type="checkbox" checked={agreed} onChange={event => agree(event.target.checked)} />我确认向所有读者开放这份数据</label>}
      <footer><button type="button" onClick={close}>取消</button>
        <button type="submit" disabled={busy || stale || !shown || 'problem' in shown || exposing && !agreed}>{initial ? '保存' : '插入'}</button></footer>
    </form>}
    {!(result && look) && <footer><button type="button" onClick={close}>取消</button></footer>}
  </>
}
