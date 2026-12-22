import type { ChainedCommands, Editor } from '@tiptap/core'
import {
  Blocks, CalendarDays, CircleHelp, Code, Heading1, Heading2, Heading3, Info, Lightbulb, List, ListChecks, ListOrdered,
  ChartLine, ClipboardCheck, GalleryHorizontal, ImageIcon, MicVocal, Minus, Pilcrow, Quote, Sheet, Table2, TriangleAlert, Workflow, type LucideIcon,
} from 'lucide-react'
import type { ReviewType } from '../../../src/review'
import type { Tone } from '../model'

export type Insert = 'choice' | 'embed' | ReviewType
export type BlockCommand = {
  id: string
  title: string
  hint: string
  icon: LucideIcon
  /** Latin names and pinyin, for people who search without switching keyboards. */
  keys: string
  group: '文字' | '列表' | '内容' | '评审'
  /** Commands that only change the current block can also convert an existing one. */
  convert?: boolean
  active?: (editor: Editor) => boolean
  run?: (chain: ChainedCommands) => ChainedCommands
  open?: Insert
}

const diagram = 'flowchart LR\n  A[提交申请] --> B{审核}\n  B -->|通过| C[发送通知]\n  B -->|退回| A'

const heading = (level: 1 | 2 | 3, icon: LucideIcon, hint: string): BlockCommand => ({
  id: 'h' + level, title: '标题 ' + level, hint, icon, keys: `h${level} heading biaoti bt${level}`, group: '文字', convert: true,
  active: editor => editor.isActive('heading', { level }), run: chain => chain.setHeading({ level }),
})
const callout = (tone: Tone, title: string, icon: LucideIcon, keys: string): BlockCommand => ({
  id: tone, title, hint: tone === 'note' ? '补充背景' : tone === 'tip' ? '给出做法' : '标出风险', icon, group: '内容',
  keys: keys + ' callout tishi', active: editor => editor.isActive('callout', { tone }),
  run: chain => chain.insertContent({ type: 'callout', attrs: { tone }, content: [{ type: 'paragraph' }] }),
})

export const blockCommands: BlockCommand[] = [
  { id: 'text', title: '正文', hint: '普通段落', icon: Pilcrow, keys: 'text paragraph zhengwen zw', group: '文字', convert: true,
    active: editor => editor.isActive('paragraph') && !editor.isActive('listItem') && !editor.isActive('taskItem'), run: chain => chain.setParagraph() },
  heading(1, Heading1, '文档大标题'),
  heading(2, Heading2, '章节'),
  heading(3, Heading3, '小节'),
  { id: 'quote', title: '引用', hint: '他人的原话', icon: Quote, keys: 'quote yinyong yy', group: '文字', convert: true,
    active: editor => editor.isActive('blockquote'), run: chain => chain.toggleBlockquote() },
  { id: 'task', title: '待办列表', hint: '可以勾选', icon: ListChecks, keys: 'todo task daiban db', group: '列表', convert: true,
    active: editor => editor.isActive('taskList'), run: chain => chain.toggleTaskList() },
  { id: 'bullet', title: '无序列表', hint: '并列几条', icon: List, keys: 'bullet list ul wuxu wx liebiao', group: '列表', convert: true,
    active: editor => editor.isActive('bulletList'), run: chain => chain.toggleBulletList() },
  { id: 'number', title: '有序列表', hint: '按步骤排', icon: ListOrdered, keys: 'number ordered ol youxu yx liebiao', group: '列表', convert: true,
    active: editor => editor.isActive('orderedList'), run: chain => chain.toggleOrderedList() },
  { id: 'table', title: '表格', hint: '三列三行起', icon: Table2, keys: 'table biaoge bg', group: '内容',
    active: editor => editor.isActive('table'), run: chain => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { id: 'choice', title: '选择题', hint: '在句子里请人拍板', icon: CircleHelp, keys: 'choice ask question xuanze xz', group: '内容', open: 'choice' },
  callout('note', '说明框', Info, 'note info shuoming sm'),
  callout('tip', '建议框', Lightbulb, 'tip jianyi jy'),
  callout('warning', '注意框', TriangleAlert, 'warning zhuyi zy'),
  { id: 'code', title: '代码块', hint: '带语法高亮', icon: Code, keys: 'code daima dm', group: '内容', convert: true,
    active: editor => editor.isActive('codeBlock'), run: chain => chain.toggleCodeBlock() },
  { id: 'mermaid', title: '流程图', hint: '用文字画图', icon: Workflow, keys: 'mermaid diagram flow liuchengtu lct', group: '内容',
    run: chain => chain.insertContent({ type: 'codeBlock', attrs: { language: 'mermaid' }, content: [{ type: 'text', text: diagram }] }) },
  { id: 'embed', title: '交互块', hint: '能操作的网页片段', icon: Blocks, keys: 'embed html jiaohu jh', group: '内容', open: 'embed' },
  { id: 'image', title: '图片', hint: '上传，也可以直接粘贴', icon: ImageIcon, keys: 'image picture photo tupian tp', group: '内容', open: 'image' },
  { id: 'today', title: '今天的日期', hint: '写入当天日期', icon: CalendarDays, keys: 'today date riqi jintian rq', group: '内容',
    run: chain => chain.insertContent(new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }) + ' ') },
  { id: 'divider', title: '分隔线', hint: '隔开两部分', icon: Minus, keys: 'divider hr fenge fg', group: '内容', run: chain => chain.setHorizontalRule() },
  { id: 'gallery', title: '方案组', hint: '并排比较，点选一个', icon: GalleryHorizontal, keys: 'gallery options compare fanganzu fa bijiao', group: '评审', open: 'gallery' },
  { id: 'check', title: '验收项', hint: '通过或驳回', icon: ClipboardCheck, keys: 'check verify review yanshou ys', group: '评审', open: 'check' },
  { id: 'records', title: '数据表', hint: '有类型和合计，可逐行改', icon: Sheet, keys: 'records data csv shujubiao sjb', group: '评审', open: 'records' },
  { id: 'chart', title: '图表', hint: '折线或柱状', icon: ChartLine, keys: 'chart graph line bar tubiao tb', group: '评审', open: 'chart' },
  { id: 'notes', title: '演讲者备注', hint: '放映时只有你看得到', icon: MicVocal, keys: 'notes speaker beizhu bz yanjiang', group: '评审', open: 'notes' },
]

export function findCommands(query: string) {
  const text = query.trim().toLowerCase()
  if (!text) return blockCommands
  // A title match outranks an alias that merely contains the letters.
  const rank = ({ title, keys }: BlockCommand) => title.toLowerCase().startsWith(text) ? 0 : title.toLowerCase().includes(text) ? 1
    : keys.split(' ').some(key => key.startsWith(text)) ? 2 : 3
  return blockCommands.map(item => ({ item, rank: rank(item) })).filter(entry => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank).map(entry => entry.item)
}
