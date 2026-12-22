/** The part of a flowchart that can be changed by pointing at it: steps, arrows and the words on them.
 * Anything richer is left to whoever writes the code, so nothing is ever rewritten and lost. */
export type FlowNode = { id: string; label: string; open: string; close: string }
export type FlowEdge = { from: string; to: string; label: string; arrow: string }
export type Flow = { head: 'flowchart' | 'graph'; direction: string; nodes: FlowNode[]; edges: FlowEdge[] }

export const blankFlow = 'flowchart LR\n  n1[" "]'

// Longer brackets first.
const shapes = [['([', '])'], ['[[', ']]'], ['[(', ')]'], ['((', '))'], ['{{', '}}'], ['[', ']'], ['(', ')'], ['{', '}']]
const reserved = ['end', 'subgraph', 'style', 'class', 'classDef', 'click', 'linkStyle', 'direction']
const unquote = (text: string) => text.trim().replace(/^"([\s\S]*)"$/, '$1').replaceAll('#quot;', '"').trim()

export function parseFlow(source: string): Flow | undefined {
  const lines = source.split('\n').map(line => line.trim().replace(/;$/, '')).filter(Boolean)
  const head = /^(flowchart|graph)\s+(TB|TD|BT|RL|LR)$/.exec(lines[0] ?? '')
  if (!head) return
  const nodes = new Map<string, FlowNode>(), edges: FlowEdge[] = []
  for (const line of lines.slice(1)) {
    let rest = line
    const step = () => {
      const id = /^\s*([\p{L}\p{N}_]+)/u.exec(rest)
      if (!id || reserved.includes(id[1])) return
      rest = rest.slice(id[0].length)
      const node = nodes.get(id[1]) ?? { id: id[1], label: id[1], open: '[', close: ']' }
      nodes.set(node.id, node)
      const shape = shapes.find(([open]) => rest.startsWith(open))
      if (!shape) return node.id
      const [open, close] = shape, inside = rest.slice(open.length)
      const quoted = /^\s*"[^"]*"\s*/.exec(inside)
      const end = quoted ? quoted[0].length : inside.indexOf(close)
      if (end < 0 || !inside.startsWith(close, end)) return
      Object.assign(node, { label: unquote(inside.slice(0, end)), open, close })
      rest = inside.slice(end + close.length)
      return node.id
    }
    let from = step()
    if (!from) return
    while (rest.trim()) {
      const link: RegExpExecArray | null = /^\s*(-->|---|-\.->|==>)(?:\s*\|([^|]*)\|)?/.exec(rest)
      const spoken: RegExpExecArray | null = link ? null : /^\s*--\s+([^->|][^|]*?)\s+-->/.exec(rest)
      if (!link && !spoken) return
      rest = rest.slice((link ?? spoken)![0].length)
      const to = step()
      if (!to) return
      edges.push({ from, to, arrow: link?.[1] ?? '-->', label: unquote(link ? link[2] ?? '' : spoken![1]) })
      from = to
    }
  }
  return { head: head[1] as Flow['head'], direction: head[2], nodes: [...nodes.values()], edges }
}

const quote = (text: string) => /["()[\]{}|<>;#]/.test(text) ? '"' + text.replaceAll('"', '#quot;') + '"' : text

export function writeFlow({ head, direction, nodes, edges }: Flow) {
  const said = new Set<string>()
  const name = (id: string) => {
    if (said.has(id)) return id
    said.add(id)
    const node = nodes.find(node => node.id === id)!
    if (node.label === id && node.open === '[') return id
    return id + node.open + (node.label ? quote(node.label) : '" "') + node.close
  }
  const lines = edges.map(({ from, to, arrow, label }) => '  ' + name(from) + ' ' + arrow + (label ? '|' + quote(label) + '|' : '') + ' ' + name(to))
  for (const node of nodes) if (!said.has(node.id)) lines.push('  ' + name(node.id))
  return [head + ' ' + direction, ...lines].join('\n')
}

/** A label stays on one line and never closes its own brackets early. */
export const tidy = (text: string) => text.replace(/[\r\n|]+/g, ' ').trim()
export const isDecision = (node: FlowNode) => node.open === '{'

/** Two people adding a step at once must not pick the same name for it, or the two would become one. */
function freshId(flow: Flow) {
  let id: string
  do id = 'n' + Math.random().toString(36).slice(2, 6)
  while (flow.nodes.some(node => node.id === id))
  return id
}

export function addStep(flow: Flow, from: string) {
  const id = freshId(flow)
  return { id, flow: { ...flow, nodes: [...flow.nodes, { id, label: '', open: '[', close: ']' }], edges: [...flow.edges, { from, to: id, arrow: '-->', label: '' }] } }
}

/** A step taken out of a chain leaves the chain joined. */
export function removeStep(flow: Flow, id: string): Flow {
  const into = flow.edges.filter(edge => edge.to === id && edge.from !== id), out = flow.edges.filter(edge => edge.from === id && edge.to !== id)
  const edges = flow.edges.flatMap(edge => {
    if (into.length === 1 && out.length === 1 && edge === into[0] && into[0].from !== out[0].to) return [{ ...edge, to: out[0].to, label: edge.label || out[0].label }]
    return edge.from === id || edge.to === id ? [] : [edge]
  })
  return { ...flow, nodes: flow.nodes.filter(node => node.id !== id), edges }
}

export const changeStep = (flow: Flow, id: string, change: Partial<FlowNode>): Flow => ({ ...flow, nodes: flow.nodes.map(node => node.id === id ? { ...node, ...change } : node) })
export const changeArrow = (flow: Flow, index: number, label: string): Flow => ({ ...flow, edges: flow.edges.map((edge, i) => i === index ? { ...edge, label } : edge) })
/** How the drawing names the nth arrow. */
export const arrowName = (flow: Flow, index: number) => {
  const { from, to } = flow.edges[index]
  return `L_${from}_${to}_${flow.edges.slice(0, index).filter(edge => edge.from === from && edge.to === to).length}`
}
