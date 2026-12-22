/** Calendar days as plain text, in the reader's own time zone. */
export const dayText = (date: Date) => date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0')
export const dayOf = (value: string) => { const [year, month, day] = value.split('-').map(Number); return new Date(year, month - 1, day) }
export const shift = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
/** A date just added from the menu opens its calendar, because today is only a guess. Kept here so commands load without the editor. */
export const guessed = { value: '' }
const week = '日一二三四五六'
export const weekday = (date: Date) => '周' + week[date.getDay()]

export function showDay(value: string, now = new Date()) {
  const date = dayOf(value)
  return (date.getFullYear() === now.getFullYear() ? '' : date.getFullYear() + '年') + (date.getMonth() + 1) + '月' + date.getDate() + '日 ' + weekday(date)
}

const near: [string, string, number][] = [['今天', 'jintian jt today', 0], ['明天', 'mingtian mt tomorrow', 1], ['后天', 'houtian ht', 2], ['昨天', 'zuotian zt yesterday', -1]]
export type DayChoice = { label: string; value: string }

/** Days that the typed words may mean. A date that has passed this year means the next one. */
export function findDays(query: string, now = new Date()): DayChoice[] {
  const text = query.trim().toLowerCase()
  if (!text) return []
  const found: DayChoice[] = near.filter(([label, keys]) => label.startsWith(text) || text.length > 1 && keys.split(' ').some(key => key.startsWith(text)))
    .map(([label, , days]) => ({ label, value: dayText(shift(now, days)) }))
  const add = (label: string, date: Date, month?: number) => { if (month === undefined || date.getMonth() === month - 1) found.push({ label, value: dayText(date) }) }
  const named = /^(下)?(?:周|星期|礼拜)([一二三四五六日天])$/.exec(text)
  if (named) {
    const day = '一二三四五六日'.indexOf(named[2] === '天' ? '日' : named[2]), monday = shift(now, -((now.getDay() + 6) % 7))
    const date = shift(monday, day + (named[1] ? 7 : 0))
    add((named[1] ? '下周' : '周') + named[2], !named[1] && date < shift(now, 0) ? shift(date, 7) : date)
  }
  const later = /^(\d{1,3})\s*(天|周)后?$/.exec(text)
  if (later) add(later[1] + ' ' + later[2] + '后', shift(now, Number(later[1]) * (later[2] === '周' ? 7 : 1)))
  const full = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(text)
  if (full) add('日期', new Date(+full[1], +full[2] - 1, +full[3]), +full[2])
  const brief = /^(\d{1,2})[-/.月](\d{1,2})[日号]?$/.exec(text)
  if (brief) {
    const date = new Date(now.getFullYear(), +brief[1] - 1, +brief[2])
    add('日期', date < shift(now, -30) ? new Date(now.getFullYear() + 1, +brief[1] - 1, +brief[2]) : date, +brief[1])
  }
  return found
}
