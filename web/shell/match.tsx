// The matching and the bold letters here are adapted from the Action Search Bar of KokonutUI:
// components/kokonutui/action-search-bar.tsx in https://github.com/kokonut-labs/kokonutui
// (fuzzyMatch, subsequence, nextWordStart, isWordStart and Highlighted).
//
// MIT License, https://github.com/kokonut-labs/kokonutui/blob/main/LICENSE
// Copyright (c) 2025 kokonutUI
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without restriction, including without limitation
// the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
// to permit persons to whom the Software is furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all copies or substantial portions of
// the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
// THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
// CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
// DEALINGS IN THE SOFTWARE.

const wordBreak = /[\s\-_/.]/
const startsWord = (text: string, i: number) => i === 0 || wordBreak.test(text[i - 1])

/** The first word start at or after `from` that holds `letter`, else `from`. */
function nextWordStart(text: string, letter: string, from: number) {
  for (let i = from; i < text.length; i++) if (text[i] === letter && startsWord(text, i)) return i
  return from
}

function subsequence(text: string, query: string, preferWordStarts: boolean) {
  const hits: number[] = []
  let score = 0, from = 0
  for (const letter of query) {
    let i = text.indexOf(letter, from)
    if (i < 0) return
    const last = hits.at(-1)
    // Unless it continues a run, jump ahead to a word start holding the letter.
    if (preferWordStarts && (last === undefined || i !== last + 1)) i = nextWordStart(text, letter, i)
    score += last !== undefined && i === last + 1 ? 6 : 1
    score += startsWord(text, i) ? 8 : 0
    score -= last === undefined ? i * 0.5 : (i - last - 1) * 0.2
    hits.push(i)
    from = i + 1
  }
  return { score, hits, whole: false }
}

/** Where `query` lies in `text`, and how good a place that is. `whole` when it lies there in one piece. */
export function match(text: string, query: string): { score: number; hits: number[]; whole: boolean } | undefined {
  const t = text.toLowerCase(), asked = query.toLowerCase(), q = asked.replace(/\s+/g, '')
  const piece = t.includes(asked) ? asked : q, at = t.indexOf(piece)
  if (at >= 0) return { score: 100 - at + (startsWord(t, at) ? 30 : 0), hits: Array.from({ length: piece.length }, (_, i) => at + i), whole: true }
  return subsequence(t, q, true) ?? subsequence(t, q, false)
}

/** The text with the letters that were hit in bold. */
export function Marked({ text, hits }: { text: string; hits: number[] }) {
  if (!hits.length) return <>{text}</>
  const hit = new Set(hits), parts: { at: number; text: string; on: boolean }[] = []
  for (let i = 0; i < text.length; i++) {
    const on = hit.has(i), last = parts.at(-1)
    if (last && last.on === on) last.text += text[i]
    else parts.push({ at: i, text: text[i], on })
  }
  return <>{parts.map(part => part.on ? <b key={part.at}>{part.text}</b> : part.text)}</>
}
