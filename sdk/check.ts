/** Something on a page that a reader would trip over. */
export type Problem = { problem: string; where: string; detail: string; count?: number; at?: string }

/** Runs inside the author's page, so it may use nothing from outside itself. The checks follow UI Stacks' page check (MIT); see THIRD_PARTY.md. */
export function inspectPage(): { width: number; problems: Problem[] } {
  const wide = innerWidth, tall = innerHeight, root = document.documentElement, found = new Map<string, Problem>()
  const words = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()
  const name = (node: Element) => {
    const kind = typeof node.className === 'string' && node.className.trim().split(/\s+/)[0], text = words(node.textContent).slice(0, 24)
    return node.tagName.toLowerCase() + (node.id ? '#' + node.id : kind ? '.' + kind : '') + (text ? '「' + text + '」' : '')
  }
  const add = (problem: string, node: Element, detail: string) => {
    // The same mistake in one kind of element is one thing to fix.
    const key = problem + '|' + node.tagName + '|' + (typeof node.className === 'string' ? node.className : '') + '|' + (node.className ? '' : node.parentElement?.className), old = found.get(key)
    if (old) old.count = (old.count ?? 1) + 1
    else found.set(key, { problem, where: name(node), detail })
  }
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!
  const colour = (value: string) => {
    pen.clearRect(0, 0, 1, 1); pen.fillStyle = '#000'; pen.fillStyle = value; pen.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data
    return [r, g, b, a / 255]
  }
  const over = (top: number[], under: number[]) => [0, 1, 2].map(index => top[index] * top[3] + under[index] * (1 - top[3])).concat(1)
  const light = (parts: number[]) => parts.slice(0, 3).map(part => { const share = part / 255; return share <= .04045 ? share / 12.92 : ((share + .055) / 1.055) ** 2.4 })
    .reduce((sum, part, index) => sum + part * [.2126, .7152, .0722][index], 0)
  /** Undefined where a picture or a gradient lies behind the words. */
  const behind = (node: Element) => {
    const layers: number[][] = []
    for (let at: Element | null = node; at; at = at.parentElement) {
      const style = getComputedStyle(at)
      if (style.backgroundImage !== 'none' || style.backdropFilter && style.backdropFilter !== 'none' || Number(style.opacity) < 1 || style.mixBlendMode !== 'normal') return
      const layer = colour(style.backgroundColor)
      if (layer[3]) layers.push(layer)
      if (layer[3] === 1) break
      // What it is laid over cannot be told from the page's structure.
      if (at !== root && (style.position === 'absolute' || style.position === 'fixed') && !layers.some(layer => layer[3] === 1)) return
    }
    return layers.reverse().reduce((under, layer) => over(layer, under), [255, 255, 255, 1])
  }
  const hidden = (style: CSSStyleDeclaration, box: DOMRect) => style.visibility === 'hidden' || style.display === 'none' || box.width < 2 || box.height < 2 || style.clipPath.startsWith('inset(50%') || style.clip === 'rect(0px, 0px, 0px, 0px)'

  const nodes = [...document.body.querySelectorAll<HTMLElement>('*')].slice(0, 6000), content: [number, number][] = [], range = document.createRange()
  if (root.scrollWidth > wide + 1) {
    const scrolls = (node: Element) => { for (let at = node.parentElement; at && at !== document.body; at = at.parentElement) if (getComputedStyle(at).overflowX !== 'visible') return true; return false }
    const guilty = nodes.filter(node => { const box = node.getBoundingClientRect(); return box.width && box.right > wide + 1 && !scrolls(node) })
    const inner = guilty.filter(node => !guilty.some(other => other !== node && node.contains(other))).sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0]
    add('页面能左右滑动', inner ?? document.body, '超出屏幕 ' + Math.round(root.scrollWidth - wide) + ' 像素')
  }
  for (const node of nodes) {
    if (/^(?:script|style|template|noscript|option|br|head|title|meta|link)$/i.test(node.tagName)) continue
    const box = node.getBoundingClientRect(), style = getComputedStyle(node)
    if (hidden(style, box)) continue
    const top = box.top + scrollY, picture = /^(?:img|svg|canvas|video|iframe|object|embed|input|textarea|select|button|hr|progress|meter|audio)$/i.test(node.tagName)
    if (picture && !node.closest('svg svg')) content.push([top, top + box.height])
    // A coloured band or a picture behind everything is something to look at. The page's own ground is not.
    else if (style.backgroundImage.includes('url(')) content.push([top, top + box.height])
    const drawn = node instanceof SVGElement
    const own = drawn && node.tagName !== 'text' ? '' : words([...node.childNodes].filter(child => child.nodeType === 3).map(child => child.textContent).join(' ')) || (node.tagName === 'text' ? words(node.textContent) : '')
    if (/^(?:a|button|input|select|summary|label)$/i.test(node.tagName) || node.getAttribute('role') === 'button') {
      const field = node as HTMLInputElement, label = field.labels?.[0]?.getBoundingClientRect(), press = label && label.height > box.height ? label : box
      const sentence = style.display === 'inline' && words(node.parentElement?.textContent).length > words(node.textContent).length
      if (wide <= 480 && node.tagName !== 'LABEL' && field.type !== 'hidden' && !field.disabled && !sentence && Math.min(press.width, press.height) < 24) add('按钮太小，手指不好按', node, Math.round(press.width) + '×' + Math.round(press.height) + ' 像素，至少 24×24')
    }
    if (!own) continue
    range.selectNodeContents(node)
    const lines = [...range.getClientRects()].filter(line => line.width && line.height), text = range.getBoundingClientRect()
    content.push([text.top + scrollY, text.bottom + scrollY])
    if (node.closest('[aria-hidden="true"]') && !drawn) continue
    const matrix = drawn ? (node as unknown as SVGGraphicsElement).getScreenCTM() : null, size = parseFloat(style.fontSize) * (matrix ? Math.hypot(matrix.a, matrix.b) : 1), count = Array.from(own).length
    if (size < 11.75 && count > 1 && !node.closest('sup,sub,rt')) add('字太小', node, (Math.round(size * 10) / 10) + ' 像素，至少 12')
    // Turned letters, whether by writing mode or by turning the box.
    let turn = 0
    for (let at: Element | null = node; at && at !== document.body; at = at.parentElement) {
      const parts = /^matrix\(([^)]+)/.exec(getComputedStyle(at).transform)?.[1].split(',').map(Number)
      if (parts) turn += Math.atan2(parts[1], parts[0]) * 180 / Math.PI
    }
    if (matrix && !turn) turn = Math.atan2(matrix.b, matrix.a) * 180 / Math.PI
    if (count > 1 && (/^(?:vertical|sideways)/.test(style.writingMode) || Math.abs(Math.abs(turn) - 90) < 25)) add('字是竖着的，要歪头看', node, '改成横排')
    else if (count >= 4 && lines.length >= 4 && !drawn && Math.max(...lines.map(line => line.width)) < size * 2.1 && /[\u2e80-\uffff]/.test(own)) add('字被挤成一两个一行', node, '这一栏只有 ' + Math.round(box.width) + ' 像素宽')
    if (drawn) continue
    const shortened = style.textOverflow === 'ellipsis' || style.webkitLineClamp && style.webkitLineClamp !== 'none'
    if (!shortened && /hidden|clip/.test(style.overflowX + style.overflowY)) {
      const across = /hidden|clip/.test(style.overflowX) ? node.scrollWidth - node.clientWidth : 0, down = /hidden|clip/.test(style.overflowY) ? node.scrollHeight - node.clientHeight : 0
      if (node.clientWidth && (across > 2 || down > size * .5)) add('字被切掉了', node, across > 2 ? '右边切掉 ' + across + ' 像素' : '下面切掉 ' + down + ' 像素')
    }
    // Words that run out of the box drawn around them.
    for (let at: HTMLElement | null = node; at && at !== document.body; at = at.parentElement) {
      const around = getComputedStyle(at)
      if (around.overflowX !== 'visible') break
      if (at !== node && around.display === 'inline' || !(parseFloat(around.borderRightWidth) && around.borderRightStyle !== 'none' || colour(around.backgroundColor)[3] > .1)) continue
      const edge = at.getBoundingClientRect()
      if (!turn && edge.width && text.right > edge.right + 2) add('字超出了框', node, '超出 ' + Math.round(text.right - edge.right) + ' 像素')
      break
    }
    // A dash that fills an empty cell is meant to be faint.
    const ground = !/[\p{L}\p{N}]/u.test(own) || Number(style.opacity) < 1 || style.webkitTextFillColor === 'rgba(0, 0, 0, 0)' || style.backgroundClip === 'text' || (node as HTMLButtonElement).disabled || node.closest('[disabled],[aria-disabled="true"]') ? undefined : behind(node)
    if (ground) {
      const [bright, dark] = [light(over(colour(style.color), ground)), light(ground)].sort((a, b) => b - a), ratio = (bright + .05) / (dark + .05)
      const least = size >= 24 || size >= 18.66 && Number(style.fontWeight) >= 700 ? 3 : 4.5
      if (ratio < least - .05) add('字和底色太接近，看不清', node, '对比度 ' + ratio.toFixed(1) + '，至少 ' + least)
    }
  }
  // Long stretches with nothing on them. The end of the page counts too.
  const end = Math.max(root.scrollHeight, tall), limit = Math.max(420, tall * .62)
  let reached = 0
  for (const [top, bottom] of content.concat([[end, end]]).sort((a, b) => a[0] - b[0])) {
    if (top - reached > limit && reached < end && (end > tall + 40 || top !== end)) {
      const above = reached
      found.set('空' + above, { problem: '大块空白', where: '从上往下 ' + Math.round(above) + ' 到 ' + Math.round(top) + ' 像素之间', detail: '有 ' + Math.round(top - above) + ' 像素什么都没有' })
    }
    reached = Math.max(reached, bottom)
  }
  // Side by side, one column much shorter than the other.
  for (const row of nodes) {
    const style = getComputedStyle(row), box = row.getBoundingClientRect()
    if (!/flex|grid/.test(style.display) || style.flexDirection.startsWith('column') && style.display.includes('flex') || box.height < 560) continue
    const sides = [...row.children].filter(child => { const at = child.getBoundingClientRect(); return at.width > 160 && at.height > 0 && !/sticky|absolute|fixed/.test(getComputedStyle(child).position) })
    const beside = sides.filter(child => sides.some(other => other !== child && Math.abs(other.getBoundingClientRect().top - child.getBoundingClientRect().top) < 40 && Math.abs(other.getBoundingClientRect().left - child.getBoundingClientRect().left) > 80))
    if (beside.length < 2) continue
    const depth = beside.map(child => {
      const stuck = [...child.querySelectorAll('*')].some(inner => getComputedStyle(inner).position === 'sticky')
      range.selectNodeContents(child)
      const inside = [...range.getClientRects()].filter(line => line.width > 1 && line.height > 1 && line.height < child.getBoundingClientRect().height * .98 || line.height > 400)
      return { child, bottom: stuck || !inside.length ? Infinity : Math.max(...inside.map(line => line.bottom)) }
    }), deepest = Math.max(...depth.map(side => side.bottom === Infinity ? 0 : side.bottom))
    for (const { child, bottom } of depth) if (deepest - bottom > 560 && bottom - box.top < (deepest - box.top) * .45) add('一栏下面空了一大块', child, '比旁边短 ' + Math.round(deepest - bottom) + ' 像素')
  }
  return { width: wide, problems: [...found.values()].slice(0, 30) }
}

/** What two widths have in common is said once. */
export function gather(seen: { width: number; problems: Problem[] }[]) {
  const all: Problem[] = []
  for (const { width, problems } of seen) for (const item of problems) {
    const same = all.find(other => other.problem === item.problem && other.where === item.where)
    if (same) same.at = same.at + '、' + width
    else all.push({ ...item, at: String(width) })
  }
  return all.slice(0, 30).map(({ at, ...item }) => ({ ...item, width: at }))
}
