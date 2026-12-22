import { Marked } from 'marked'

const signals = [/^#{1,6} \S/m, /^\s*[-*+] \S/m, /^\s*\d+[.)] \S/m, /^\s*>\s?\S/m, /^(```|~~~)/m, /^\|.+\|\s*\n\|[\s:|-]+\|/m,
  /\*\*[^*\n]+\*\*/, /\[[^\]\n]+\]\((?:https?:|mailto:)[^)\s]+\)/, /^(?:---|\*\*\*)\s*$/m]

/** One marker can be ordinary punctuation. Structure on its own line, or two different markers, is Markdown. */
export function looksLikeMarkdown(text: string) {
  if (/^\s*(#{1,6} \S|```|\|.+\|\s*\n\|[\s:|-]+\|)/m.test(text)) return true
  return signals.filter(signal => signal.test(text)).length >= (text.includes('\n') ? 1 : 2)
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

const markdown = new Marked({
  gfm: true,
  renderer: {
    // Pasted markup stays visible as text. It must never become an executable block.
    html: ({ text }) => escape(text),
    image: ({ href, text }) => `<a href="${escape(href)}">${escape(text || href)}</a>`,
    list(token) {
      const items = token.items.map(item => {
        // A tight item holds bare text. The editor needs a paragraph before any nested list.
        const content = item.tokens.filter(token => token.type !== 'checkbox').map(token => token.type === 'text'
          ? `<p>${this.parser.parseInline('tokens' in token && token.tokens || [token])}</p>` : this.parser.parse([token])).join('')
        return item.task ? `<li data-type="taskItem" data-checked="${!!item.checked}">${content}</li>` : `<li>${content}</li>`
      }).join('')
      if (token.items.length && token.items.every(item => item.task)) return `<ul data-type="taskList">${items}</ul>`
      return token.ordered ? `<ol start="${Number(token.start) || 1}">${items}</ol>` : `<ul>${items}</ul>`
    },
  },
})

export const markdownToHtml = (text: string) => markdown.parse(text, { async: false })
