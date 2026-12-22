import { cellProblem, isReference, type Cell, type Column, type Records } from './review.ts'
import { ContentError } from './errors.ts'

/** RFC 4180 rows. Quoted fields may hold commas, quotes and line breaks. */
export function parseCsv(source: string, separator = ',') {
  const text = source.replace(/^\ufeff/, ''), rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  const end = () => { row.push(field); field = '' }
  for (let at = 0; at < text.length; at++) {
    const char = text[at]
    if (quoted) {
      if (char !== '"') field += char
      else if (text[at + 1] === '"') { field += '"'; at++ }
      else quoted = false
    } else if (char === '"' && !field) quoted = true
    else if (char === separator) end()
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[at + 1] === '\n') at++
      end(); rows.push(row); row = []
    } else field += char
  }
  if (field || row.length) { end(); rows.push(row) }
  return rows.filter(cells => cells.some(cell => cell.trim()))
}

const numeric = (text: string) => /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text) && !/^-?0\d/.test(text)
function read(column: Column, text: string): Cell | undefined {
  const value = text.trim()
  if (!value) return
  if (column.type === 'number') return numeric(value) ? Number(value.replaceAll(',', '')) : value
  if (column.type === 'check') return /^(?:true|yes|1|是|✓)$/i.test(value) ? true : /^(?:false|no|0|否)$/i.test(value) ? false : value
  return value
}

/** The first column names the points. Every other column is a series. */
export function chartFromCsv(source: string) {
  const [head, ...body] = parseCsv(source)
  if (!head || head.length < 2 || !body.length) throw new ContentError('图表的 CSV 需要至少两列和一行数据。第一列是横轴，其他每列是一组数值。')
  return { x: body.map(row => (row[0] ?? '').trim()), series: head.slice(1).map((name, index) => ({ name: name.trim(), values: body.map((row, number) => {
    const value = (row[index + 1] ?? '').trim()
    if (value && !numeric(value)) throw new ContentError('第 ' + (number + 2) + ' 行「' + name.trim() + '」需要是数字。')
    return value ? Number(value.replaceAll(',', '')) : null
  }) })) }
}

function hash(text: string) {
  let value = 0x811c9dc5
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 0x01000193) >>> 0
  return value.toString(36)
}

/** Decisions are remembered by row id. Without an id column, a row is the same row when its first cell is the same. */
function carryIds(rows: Records['rows'], first: string, previous: Records['rows']) {
  const taken = new Set(previous.map(row => row.id)), before = new Map<string, string[]>()
  const content = (row: Records['rows'][number]) => String(row[first] ?? '')
  for (const row of previous) before.set(content(row), [...before.get(content(row)) ?? [], row.id])
  for (const row of rows) {
    let id = before.get(content(row))?.shift()
    if (!id) {
      // Made from the content, so a removed row's number is not handed to a different row later.
      const base = 'r' + hash(content(row))
      id = base
      for (let n = 2; taken.has(id); n++) id = base + '-' + n
      taken.add(id)
    }
    row.id = id
  }
}

/** Match headers to known columns, or name and type new ones from their values. A row keeps its id when the file has one.
 * `previous` is the table being replaced. Editable columns added by hand stay, with what was in them. */
export function recordsFromCsv(source: string, known: Column[] = [], previous?: Records['rows']): Pick<Records, 'columns' | 'rows'> {
  const [head, ...body] = parseCsv(source)
  if (!head?.length) throw new ContentError('CSV 里没有内容。第一行要写列名。')
  const names = head.map(name => name.trim())
  if (names.some(name => !name) || new Set(names).size !== names.length) throw new ContentError('CSV 的列名不能为空，也不能重复。')
  const idAt = names.findIndex(name => name.toLowerCase() === 'id')
  const used = new Set<string>()
  const columns = names.map((label, index): Column | undefined => {
    if (index === idAt) return
    const match = known.find(column => column.id === label || column.label === label)
    if (match) { used.add(match.id); return match }
    const filled = body.map(row => (row[index] ?? '').trim()).filter(Boolean), all = (test: (text: string) => boolean) => filled.length > 0 && filled.every(test)
    let id = isReference(label) && label !== 'id' ? label : 'c' + (index + 1)
    while (used.has(id) || known.some(column => column.id === id)) id += '_'
    used.add(id)
    const type = all(numeric) ? 'number' : all(text => !cellProblem({ id, label, type: 'date' }, text)) ? 'date' : all(text => /^https?:\/\/\S+$/.test(text)) ? 'link' : 'text'
    return { id, label: label.slice(0, 60), type }
  })
  const rows = body.map((cells, number) => {
    const id = idAt < 0 ? 'r' + (number + 1) : (cells[idAt] ?? '').trim(), row: Records['rows'][number] = { id }
    if (!isReference(id)) throw new ContentError('第 ' + (number + 2) + ' 行的 id 请用字母、数字、横线或下划线。')
    columns.forEach((column, index) => {
      const value = column && read(column, cells[index] ?? '')
      if (value === undefined || !column) return
      const problem = cellProblem(column, value)
      if (problem) throw new ContentError('第 ' + (number + 2) + ' 行「' + column.label + '」' + problem + '，收到 ' + JSON.stringify(value).slice(0, 60) + '。')
      row[column.id] = value
    })
    return row
  })
  const found = columns.filter(column => column !== undefined)
  if (previous && idAt < 0 && found.length) carryIds(rows, found[0].id, previous)
  const old = new Map(previous?.map(row => [row.id, row]))
  known.forEach((column, at) => {
    if (!column.editable || used.has(column.id)) return
    // Beside the neighbour it had. With no neighbour here it goes last, because the first column names each row.
    const left = found.indexOf(known[at - 1]), right = found.indexOf(known[at + 1])
    found.splice(left >= 0 ? left + 1 : right >= 0 ? right : found.length, 0, column)
    for (const row of rows) {
      const value = old.get(row.id)?.[column.id]
      if (value !== undefined && !cellProblem(column, value)) row[column.id] = value
    }
  })
  return { columns: found, rows }
}
