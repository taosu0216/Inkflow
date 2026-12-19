const services = [
  { id: 'brakes', name: '刹车调校', detail: '调整间隙与刹把行程', price: 48, minutes: 20 },
  { id: 'drive', name: '变速调校', detail: '校准前后拨与线张力', price: 58, minutes: 25 },
  { id: 'chain', name: '链条清洁', detail: '去油、清洁与润滑', price: 36, minutes: 15 },
  { id: 'tire', name: '内胎修补', detail: '查找漏点并补胎充气', price: 28, minutes: 20 },
  { id: 'wheel', name: '轮组校正', detail: '调整辐条与轮圈偏摆', price: 68, minutes: 30 },
  { id: 'check', name: '整车检查', detail: '检查传动、紧固件与胎压', price: 80, minutes: 35 }
]
const stages = ['待接车', '检修中', '待取车', '已取车']
const invalid = error => ({ error })
const validCode = id => typeof id === 'string' && /^RL-[A-HJ-NP-Z2-9]{8}$/.test(id)
const safeText = (value, size) => typeof value === 'string' && value.trim() &&
  value.length <= size && !/[@＠\u0000-\u001f<>]|(?:[0-9０-９][ .＋+()（）－-]*){5}|(?:[零一二三四五六七八九〇幺]){6}|https?:|www\.|地址|电话|手机|微信|邮箱|联系|姓名|身份证|住址|QQ|wechat/i.test(value)

function estimate(ids) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > services.length) {
    return invalid('请选择维修项目。')
  }
  const items = services.filter(item => ids.includes(item.id))
  if (items.length !== ids.length) return invalid('项目有重复或已下架，请重新选择。')
  return {
    items,
    total: items.reduce((amount, item) => amount + item.price, 0),
    minutes: items.reduce((time, item) => time + item.minutes, 0)
  }
}

const ticketOf = row => ({ ...row.value, id: row.key, version: row.version })
const byTime = (a, b) => b.created - a.created
async function tickets(data) {
  return (await data.list('tickets'))
    .filter(row => validCode(row.key) && Array.isArray(row.value?.items) &&
      stages[row.value.stage] && Array.isArray(row.value.times))
    .map(ticketOf).sort(byTime)
}

async function view(data) {
  const rows = await data.list('views')
  return rows.find(row => row.key === 'current')?.value ?? { active: null, recent: [] }
}

async function remember(data, id) {
  const previous = await view(data)
  const recent = id ? [id, ...previous.recent.filter(key => key !== id)].slice(0, 12) : previous.recent
  await data.put('views', 'current', { active: id, recent })
  return recent
}

async function inspect(data, list, id) {
  const ticket = list.find(item => item.id === id)
  if (!ticket) return invalid('没找到这张工单，请核对工单号。')
  return { ticket, recent: await remember(data, id) }
}

async function run(action, input, data) {
  const { id, ids } = input
  if (action === 'quote') return estimate(ids)
  if (action === 'workshop') return { tickets: await tickets(data), stages }
  if (action === 'clear') return { recent: await remember(data, null) }
  if (action === 'start') {
    const { active, recent } = await view(data)
    const ticket = active ? (await tickets(data)).find(job => job.id === active) : null
    return { services, stages, recent, ticket: ticket || null }
  }
  if (!validCode(id)) return invalid('工单号应包含 RL 和 8 位字母或数字。')
  if (action === 'lookup') return inspect(data, await tickets(data), id)
  if (action === 'create') {
    const quote = estimate(ids)
    if (quote.error) return quote
    if (!safeText(input.bike, 24) || !safeText(input.note, 64)) {
      return invalid('请填写虚构车型与简短车况，去掉姓名、电话和地址等个人信息。')
    }
    const now = Date.now()
    const job = {
      bike: input.bike.trim(), note: input.note.trim(), stage: 0,
      created: now, times: [now], ...quote
    }
    const existing = (await tickets(data)).find(ticket => ticket.id === id)
    if (existing) {
      if (existing.bike !== job.bike || existing.note !== job.note ||
        existing.items.map(x => x.id).join(',') !== job.items.map(x => x.id).join(',')) {
        return invalid('工单号重复，请刷新页面。')
      }
      return inspect(data, [existing], id)
    }
    const rows = await data.put('tickets', id, job, 0)
    return inspect(data, rows.filter(row => row.key === id).map(ticketOf), id)
  }
  if (action === 'advance') {
    const current = (await tickets(data)).find(job => job.id === id)
    if (!current) return invalid('找不到这张工单，请刷新列表。')
    if (current.version !== input.version) return invalid('工单进度有变化，请刷新列表。')
    if (current.stage >= stages.length - 1) return invalid('车辆已取走。')
    const { version, id: key, ...job } = current
    job.stage += 1
    job.times.push(Date.now())
    try {
      const rows = await data.put('tickets', key, job, version)
      return { ticket: ticketOf(rows.find(row => row.key === key)) }
    } catch {
      return invalid('未能更新进度，请刷新列表后重试。')
    }
  }
  return invalid('未知操作。')
}

export default {
  async fetch(request, env) {
    const action = request.url.split('?')[0].split('/').pop()
    if (action === 'workshop' || action === 'advance') {
      const actor = await env.inkflow.actor()
      if (!actor?.member || !['edit', 'owner'].includes(actor.role)) {
        return Response.json({ error: '仅有编辑权限的店员可以查看工单列表和更新进度。' }, { status: 403 })
      }
    }
    const input = await request.json()
    const result = await run(action, input, env.inkflow.data)
    return Response.json(result)
  }
}
