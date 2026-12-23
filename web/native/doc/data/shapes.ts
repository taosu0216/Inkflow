import type { Chart, Column, Live, Records, Stat, Stats } from '../../../../src/review.ts'

/** One change to one place in a data block. `was` is what the person saw there when they made it. */
export type Edit = { path: (string | number)[]; was: unknown; now: unknown; /** The row or column a new one follows. */ after?: string }
export type Block = Records | Chart | Live | Stats

/** Two values that are stored alike. The order of keys does not matter. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const keys = Object.keys(a as object)
  return keys.length === Object.keys(b as object).length && keys.every(key => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

const columnKeys = ['label', 'type', 'options', 'editable', 'total'] as const

function recordsDiff(old: Records, next: Records) {
  const edits: Edit[] = []
  const put = (path: Edit['path'], was: unknown, now: unknown, after?: string) => { if (!same(was, now)) edits.push({ path, was, now, ...after !== undefined && { after } }) }
  put(['title'], old.title ?? null, next.title ?? null)
  const columns = new Map(old.columns.map(column => [column.id, column])), rows = new Map(old.rows.map(row => [row.id, row]))
  next.columns.forEach((column, at) => {
    const before = columns.get(column.id)
    if (!before) return put(['column', column.id], null, column, next.columns[at - 1]?.id ?? '')
    for (const key of columnKeys) put(['column', column.id, key], before[key] ?? null, column[key] ?? null)
  })
  for (const column of old.columns) if (!next.columns.some(item => item.id === column.id)) put(['column', column.id], column, null)
  const kept = (list: Column[], other: Column[]) => list.filter(column => other.some(item => item.id === column.id)).map(column => column.id)
  put(['order'], kept(old.columns, next.columns), kept(next.columns, old.columns))
  next.rows.forEach((row, at) => {
    const before = rows.get(row.id)
    if (!before) return put(['row', row.id], null, row, next.rows[at - 1]?.id ?? '')
    for (const column of next.columns) put(['cell', row.id, column.id], before[column.id] ?? null, row[column.id] ?? null)
  })
  const ids = new Set(next.rows.map(row => row.id))
  for (const row of old.rows) if (!ids.has(row.id)) put(['row', row.id], row, null)
  return edits
}

/** `after` names the neighbour a new item follows. Without that neighbour it goes last. */
function insertAfter<T extends { id: string }>(list: T[], item: T, after = '') {
  const at = after ? list.findIndex(other => other.id === after) + 1 : 0
  return list.toSpliced(after && !at ? list.length : at, 0, item)
}

function recordsApply(block: Records, { path, was, now, after }: Edit): Records | undefined {
  const [kind, id, key] = path as string[]
  if (kind === 'title') {
    if (!same(block.title ?? null, was)) return
    const { title: _, ...rest } = block
    return now === null ? rest : { ...rest, title: String(now) }
  }
  if (kind === 'order') {
    const current = block.columns.map(column => column.id).filter(column => (was as string[]).includes(column))
    if (!same(current, was)) return
    const queue = (now as string[]).flatMap(column => block.columns.filter(item => item.id === column))
    return { ...block, columns: block.columns.map(column => (was as string[]).includes(column.id) ? queue.shift() ?? column : column) }
  }
  if (kind === 'column' && key === undefined) {
    const found = block.columns.find(column => column.id === id)
    if (now === null) return found && block.columns.length > 1 ? { ...block, columns: block.columns.filter(column => column !== found) } : undefined
    return found ? undefined : { ...block, columns: insertAfter(block.columns, now as Column, after) }
  }
  if (kind === 'column') {
    const found = block.columns.find(column => column.id === id)
    if (!found || !same(found[key as keyof Column] ?? null, was)) return
    const changed: Record<string, unknown> = { ...found, [key]: now }
    if (now === null) delete changed[key]
    return { ...block, columns: block.columns.map(column => column === found ? changed as Column : column) }
  }
  if (kind === 'row') {
    const found = block.rows.find(row => row.id === id)
    if (now === null) return found && { ...block, rows: block.rows.filter(row => row !== found) }
    return found ? undefined : { ...block, rows: insertAfter(block.rows, now as Records['rows'][number], after) }
  }
  const found = block.rows.find(row => row.id === id)
  if (!found || !block.columns.some(column => column.id === key) || !same(found[key] ?? null, was)) return
  const changed = { ...found, [key]: now as Records['rows'][number][string] }
  if (now === null) delete changed[key]
  return { ...block, rows: block.rows.map(row => row === found ? changed : row) }
}

type Point = { x: string; values: (number | null)[] }
const point = (chart: Chart, at: number): Point => ({ x: chart.x[at], values: chart.series.map(series => series.values[at]) })
const emptyPoint = (value: Point) => !value.x && value.values.every(number => number === null)
const emptyLine = (value: Chart['series'][number]) => !value.name && value.values.every(number => number === null)

/** A chart has no ids. Rows and number columns are only ever taken out one at a time, or added at the end. */
function chartDiff(old: Chart, next: Chart) {
  const edits: Edit[] = []
  const put = (path: Edit['path'], was: unknown, now: unknown) => { if (!same(was, now)) edits.push({ path, was, now }) }
  for (const key of ['title', 'unit', 'note', 'form'] as const) put([key], old[key] ?? null, next[key] ?? null)
  if (next.x.length < old.x.length) {
    let at = 0
    while (at < next.x.length && same(point(old, at), point(next, at))) at++
    put(['point', at], point(old, at), null)
    return edits
  }
  if (next.series.length < old.series.length) {
    let at = 0
    while (at < next.series.length && same(old.series[at], next.series[at])) at++
    put(['line', at], old.series[at], null)
    return edits
  }
  old.series.forEach((series, at) => put(['name', at], series.name, next.series[at].name))
  for (let at = old.series.length; at < next.series.length; at++) put(['line', at], null, next.series[at])
  old.x.forEach((label, at) => {
    put(['x', at], label, next.x[at])
    old.series.forEach((series, line) => put(['value', line, at], series.values[at], next.series[line].values[at]))
  })
  for (let at = old.x.length; at < next.x.length; at++) put(['point', at], null, point(next, at))
  return edits
}

function chartApply(chart: Chart, { path, was, now }: Edit): Chart | undefined {
  const [kind, index, row] = path as [string, number, number]
  if (kind === 'title' || kind === 'unit' || kind === 'note' || kind === 'form') {
    if (!same(chart[kind] ?? null, was)) return
    const next: Record<string, unknown> = { ...chart, [kind]: now }
    if (now === null) delete next[kind]
    return next as Chart
  }
  const rows = (change: <T>(list: T[], line: number) => T[]): Chart => ({ ...chart, x: change(chart.x, -1),
    series: chart.series.map((series, line) => ({ ...series, values: change(series.values, line) })) })
  if (kind === 'point') {
    const added = now as Point | null
    if (!added) return chart.x.length > 1 && index < chart.x.length && same(point(chart, index), was) ? rows(list => list.toSpliced(index, 1)) : undefined
    // Two people may add a row at once. The same empty row is one row. Different words make two.
    if (index < chart.x.length && (emptyPoint(added) || same(point(chart, index), added))) return
    const at = Math.min(index, chart.x.length)
    return rows(<T,>(list: T[], line: number) => list.toSpliced(index < chart.x.length ? chart.x.length : at, 0, (line < 0 ? added.x : added.values[line] ?? null) as T))
  }
  if (kind === 'line') {
    const added = now as Chart['series'][number] | null
    if (!added) return chart.series.length > 1 && same(chart.series[index], was) ? { ...chart, series: chart.series.toSpliced(index, 1) } : undefined
    if (chart.series[index] && (emptyLine(added) || same(chart.series[index], added))) return
    const values = Array.from({ length: chart.x.length }, (_, at) => added.values[at] ?? null)
    return chart.series.length < 6 ? { ...chart, series: [...chart.series, { ...added, values }] } : undefined
  }
  if (kind === 'name') {
    if (!chart.series[index] || !same(chart.series[index].name, was)) return
    return { ...chart, series: chart.series.map((series, at) => at === index ? { ...series, name: String(now) } : series) }
  }
  if (kind === 'x') return index < chart.x.length && same(chart.x[index], was) ? { ...chart, x: chart.x.with(index, String(now)) } : undefined
  if (!chart.series[index] || row >= chart.x.length || !same(chart.series[index].values[row], was)) return
  return { ...chart, series: chart.series.map((series, at) => at === index ? { ...series, values: series.values.with(row, now as number | null) } : series) }
}

function liveDiff(old: Live, next: Live) {
  const keys = new Set([...Object.keys(old), ...Object.keys(next)]) as Set<keyof Live>
  return [...keys].flatMap((key): Edit[] => same(old[key] ?? null, next[key] ?? null) ? [] : [{ path: [key], was: old[key] ?? null, now: next[key] ?? null }])
}
function liveApply(live: Live, { path: [key], was, now }: Edit): Live | undefined {
  if (!same(live[key as keyof Live] ?? null, was)) return
  const next: Record<string, unknown> = { ...live, [key]: now }
  if (now === null) delete next[key]
  return next as Live
}

function statsDiff(old: Stats, next: Stats) {
  const edits: Edit[] = [], held = new Map(old.items.map(item => [item.id, item]))
  const put = (path: Edit['path'], was: unknown, now: unknown, after?: string) => { if (!same(was, now)) edits.push({ path, was, now, ...after !== undefined && { after } }) }
  put(['title'], old.title ?? null, next.title ?? null)
  next.items.forEach((item, at) => {
    const before = held.get(item.id)
    if (!before) return put(['item', item.id], null, item, next.items[at - 1]?.id ?? '')
    for (const key of new Set([...Object.keys(before), ...Object.keys(item)]) as Set<keyof Stat>) put(['item', item.id, key], before[key] ?? null, item[key] ?? null)
  })
  for (const item of old.items) if (!next.items.some(other => other.id === item.id)) put(['item', item.id], item, null)
  return edits
}
function statsApply(stats: Stats, { path: [kind, id, key], was, now, after }: Edit): Stats | undefined {
  if (kind === 'title') {
    if (!same(stats.title ?? null, was)) return
    const { title: _, ...rest } = stats
    return now === null ? rest : { ...rest, title: String(now) }
  }
  const found = stats.items.find(item => item.id === id)
  if (key === undefined) {
    if (now === null) return found && stats.items.length > 1 ? { ...stats, items: stats.items.filter(item => item !== found) } : undefined
    return found || stats.items.length >= 12 ? undefined : { ...stats, items: insertAfter(stats.items, now as Stat, after) }
  }
  if (!found || !same(found[key as keyof Stat] ?? null, was)) return
  const changed: Record<string, unknown> = { ...found, [key]: now }
  if (now === null) delete changed[key]
  return { ...stats, items: stats.items.map(item => item === found ? changed as Stat : item) }
}

export const shapes = {
  records: { diff: recordsDiff, apply: recordsApply },
  chart: { diff: chartDiff, apply: chartApply },
  live: { diff: liveDiff, apply: liveApply },
  stats: { diff: statsDiff, apply: statsApply },
} as Record<string, { diff: (old: Block, next: Block) => Edit[]; apply: (block: Block, edit: Edit) => Block | undefined }>
