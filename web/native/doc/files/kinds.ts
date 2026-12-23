import { File, FileArchive, FileCode, FileHeadphone, FileImage, FilePlay, FileSpreadsheet, FileText, type LucideIcon } from 'lucide-react'
import type { Attachment } from '../../../../src/review'

export type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'word' | 'slides' | 'markdown' | 'table' | 'json' | 'code' | 'other'

const languages: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', go: 'go',
  rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php', sh: 'bash',
  bash: 'bash', zsh: 'bash', sql: 'sql', css: 'css', scss: 'scss', less: 'less', html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', vue: 'xml',
  yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', conf: 'ini', diff: 'diff', patch: 'diff', lua: 'lua', r: 'r', pl: 'perl', graphql: 'graphql',
}

export const extension = (name: string) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? ''
/** The language a text file is coloured as. Logs and unknown names stay plain. */
export const languageOf = (name: string) => languages[extension(name)]

/** The stored type comes from the contents. The name only chooses how to lay out text. */
export function kindOf({ src, name }: Attachment): Kind {
  const type = src.slice(src.lastIndexOf('.') + 1)
  if (/^(?:png|jpg|webp|gif)$/.test(type)) return 'image'
  if (/^(?:mp4|webm|mov)$/.test(type)) return 'video'
  if (/^(?:mp3|m4a|wav|ogg)$/.test(type)) return 'audio'
  if (type === 'pdf') return 'pdf'
  const ending = extension(name)
  // Office files are stored without a type of their own. A wrong ending is found out when the file is opened.
  if (type === 'bin') return ending === 'docx' ? 'word' : ending === 'pptx' ? 'slides' : 'other'
  if (type !== 'txt') return 'other'
  if (ending === 'md' || ending === 'markdown') return 'markdown'
  if (ending === 'csv' || ending === 'tsv') return 'table'
  return ending === 'json' ? 'json' : 'code'
}

const icons: Record<Kind, LucideIcon> = { image: FileImage, video: FilePlay, audio: FileHeadphone, pdf: FileText, word: FileText, slides: FileText, markdown: FileText,
  table: FileSpreadsheet, json: FileCode, code: FileCode, other: File }
export function iconOf(kind: Kind, name: string) {
  const ending = extension(name)
  if (kind !== 'other') return icons[kind]
  if (/^(?:zip|rar|7z|gz|tar|bz2|xz|dmg)$/.test(ending)) return FileArchive
  if (/^(?:xlsx?|numbers|ods)$/.test(ending)) return FileSpreadsheet
  return /^(?:docx?|pages|odt|rtf|pptx?|key)$/.test(ending) ? FileText : File
}

export function sizeOf(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024, unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return (value < 10 ? value.toFixed(1) : Math.round(value)) + ' ' + units[unit]
}
