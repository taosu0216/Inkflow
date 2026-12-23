/** One stretch of speech. `at` is where it starts, in seconds. */
export type Line = { at: number; text: string; who?: string }

const clock = /(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/
const seconds = (found: RegExpExecArray) => Number(found[1] ?? 0) * 3600 + Number(found[2]) * 60 + Number(found[3]) + Number('0.' + (found[4] ?? 0))
const tidy = (text: string) => text.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').replace(/\s+/g, ' ').trim()

/** 「小林：先看数据」 names its speaker. A time or a web address before a colon does not. */
function spoken(text: string, who?: string): Omit<Line, 'at'> {
  const found = who ? null : /^([^\s:：，。？！,.?!][^:：，。？！,?!]{0,23})[:：]\s*(?!\/\/)(\S.*)$/.exec(text)
  const name = who ?? (found && !/\d$/.test(found[1]) ? found[1].trim() : undefined)
  return { text: found && name === found[1].trim() ? found[2] : text, ...name && { who: name } }
}

/** Reads subtitles (SRT, VTT, LRC) and the notes meeting programs export, where a time stands before the words or beside the name. */
export function readTranscript(source: string): Line[] {
  const lines: Line[] = [], rows = source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')
  const cues = rows.some(row => row.includes('-->'))
  let open: { at: number; who?: string; words: string[] } | undefined
  const close = () => {
    const text = open && tidy(open.words.join(' '))
    if (open && text) lines.push({ at: Math.round(open.at * 100) / 100, ...spoken(text, open.who) })
    open = undefined
  }
  for (const raw of rows) {
    const row = raw.trim()
    if (cues) {
      const found = row.includes('-->') && clock.exec(row)
      if (found) { close(); open = { at: seconds(found), words: [] } }
      else if (!row) close()
      else if (open) {
        const voice = /^<v(?:\.[\w.]+)?\s+([^>]+)>/.exec(row)
        if (voice) open.who = voice[1].trim().slice(0, 60)
        open.words.push(row)
      }
      continue
    }
    if (!row) continue
    const found = clock.exec(row), before = found && row.slice(0, found.index).replace(/[[(（【]\s*$/, '').trim(), after = found && row.slice(found.index + found[0].length).replace(/^\s*[\])）】]/, '').trim()
    // A time deep inside a sentence is something somebody said.
    if (found && before !== null && before.length <= 24 && !/[，。？！,?!]/.test(before) && !(open && !open.words.length && after && before)) {
      close()
      open = { at: seconds(found), ...before && { who: before.replace(/[:：]$/, '').trim() }, words: after ? [after] : [] }
    } else open?.words.push(row)
  }
  close()
  return lines.sort((a, b) => a.at - b.at)
}
export const transcriptLimits = { lines: 3000, words: 60_000 }
/** 3:07, or 1:03:07 once it runs past an hour. */
export function moment(at: number) {
  const whole = Math.floor(at), two = (value: number) => String(value).padStart(2, '0'), hours = Math.floor(whole / 3600), minutes = Math.floor(whole / 60) % 60
  return (hours ? hours + ':' + two(minutes) : String(minutes)) + ':' + two(whole % 60)
}
