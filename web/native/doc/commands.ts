import type { ChainedCommands, Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import {
  AtSign, Blocks, CalendarDays, CalendarRange, ChartLine, ClipboardCheck, Code, GalleryHorizontal, Heading1, Heading2, Heading3, ImageIcon, Info,
  List, ListChecks, ListOrdered, MicVocal, Minus, Paperclip, Pilcrow, Plug, Quote, Sheet, Table2, Vote, Workflow, type LucideIcon,
} from 'lucide-react'
import type { ReviewType } from '../../../src/review'
import { insertPoll } from './Poll'
import { insertCalendar } from './calendar/insert'
import { dayText, findDays, guessed, showDay } from './days'

export type Insert = 'embed' | ReviewType
export type Group = '日期' | '基础' | '插入' | '一起决定' | '数据' | '放映'
export type BlockCommand = {
  id: string
  title: string
  /** Shown for the highlighted item only. It says what a name alone does not. */
  hint: string
  icon: LucideIcon
  /** Latin names and pinyin, for people who search without switching keyboards. */
  keys: string
  group: Group
  /** Typing this at the start of a line does the same. */
  mark?: string
  /** Commands that only change the current block can also convert an existing one. */
  convert?: boolean
  active?: (editor: Editor) => boolean
  run?: (chain: ChainedCommands) => ChainedCommands
  open?: Insert
  /** What the dialog starts from, such as a connected service. */
  preset?: string
}

const diagram = 'flowchart LR\n  A[提交申请] --> B{审核}\n  B -->|通过| C[发送通知]\n  B -->|退回| A'

const heading = (level: 1 | 2 | 3, icon: LucideIcon, hint: string): BlockCommand => ({
  id: 'h' + level, title: '标题 ' + level, hint, icon, keys: `h${level} heading biaoti bt${level}`, group: '基础', mark: '#'.repeat(level), convert: true,
  active: editor => editor.isActive('heading', { level }), run: chain => chain.setHeading({ level }),
})

/** Writing first, then things to put in, then data and decisions. The first screen covers most needs. */
export const blockCommands: BlockCommand[] = [
  { id: 'text', title: '正文', hint: '普通段落', icon: Pilcrow, keys: 'text paragraph zhengwen zw', group: '基础', convert: true,
    active: editor => editor.isActive('paragraph') && !editor.isActive('listItem') && !editor.isActive('taskItem'), run: chain => chain.setParagraph() },
  heading(1, Heading1, '大标题，放映时从这里开始新的一页'),
  heading(2, Heading2, '章节标题，放映时从这里开始新的一页'),
  heading(3, Heading3, '小节标题'),
  { id: 'task', title: '待办', hint: '可以勾选，可以 @ 负责的人和写日期', icon: ListChecks, keys: 'todo task daiban db', group: '基础', mark: '[ ]', convert: true,
    active: editor => editor.isActive('taskList'), run: chain => chain.toggleTaskList() },
  { id: 'bullet', title: '无序列表', hint: '并列的几条', icon: List, keys: 'bullet list ul wuxu wx liebiao', group: '基础', mark: '-', convert: true,
    active: editor => editor.isActive('bulletList'), run: chain => chain.toggleBulletList() },
  { id: 'number', title: '有序列表', hint: '有先后的步骤', icon: ListOrdered, keys: 'number ordered ol youxu yx liebiao', group: '基础', mark: '1.', convert: true,
    active: editor => editor.isActive('orderedList'), run: chain => chain.toggleOrderedList() },
  { id: 'quote', title: '引用', hint: '别人的原话', icon: Quote, keys: 'quote yinyong yy', group: '基础', mark: '>', convert: true,
    active: editor => editor.isActive('blockquote'), run: chain => chain.toggleBlockquote() },
  { id: 'code', title: '代码', hint: '按语言高亮，可以一键复制', icon: Code, keys: 'code daima dm', group: '基础', mark: '```', convert: true,
    active: editor => editor.isActive('codeBlock'), run: chain => chain.toggleCodeBlock() },
  { id: 'divider', title: '分隔线', hint: '放映时从这里开始新的一页', icon: Minus, keys: 'divider hr fenge fg', group: '基础', mark: '---', run: chain => chain.setHorizontalRule() },
  { id: 'image', title: '图片', hint: '也可以直接粘贴或拖进来', icon: ImageIcon, keys: 'image picture photo tupian tp', group: '插入', open: 'image' },
  { id: 'file', title: '视频和文件', hint: '视频、PDF、表格和文本能在页面里直接看', icon: Paperclip, keys: 'file video audio pdf attachment upload wenjian wj shipin sp fujian fj yinpin', group: '插入', open: 'file' },
  { id: 'table', title: '表格', hint: '自由填写的表格，可以拖动列宽', icon: Table2, keys: 'table biaoge bg', group: '插入',
    active: editor => editor.isActive('table'), run: chain => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { id: 'calendar', title: '日历', hint: '一段时间的格子，在里面记待办、指派给人', icon: CalendarRange, keys: 'calendar schedule rili rl riqi 日期 日程 排期 待办', group: '插入', run: insertCalendar },
  { id: 'callout', title: '提示框', hint: '点图标可以换成建议或注意', icon: Info, keys: 'callout note tip warning tishi ts shuoming jianyi zhuyi', group: '插入', active: editor => editor.isActive('callout'),
    run: chain => chain.insertContent({ type: 'callout', attrs: { tone: 'note' }, content: [{ type: 'paragraph' }] }) },
  { id: 'person', title: '提到某人', hint: '对方会在侧边栏「Inbox」里看到', icon: AtSign, keys: 'mention at person tidao td chengyuan', group: '插入', mark: '@', run: chain => chain.insertContent('@') },
  { id: 'date', title: '日期', hint: '插入后可以在日历里改。也可以直接输入「/明天」或「/12月25日」', icon: CalendarDays, keys: 'date day riqi rq jintian', group: '插入',
    run: chain => insertDay(chain, dayText(new Date()), true) },
  { id: 'mermaid', title: '流程图', hint: '用几行文字描述，自动画出来', icon: Workflow, keys: 'mermaid diagram flow liuchengtu lct', group: '插入',
    run: chain => chain.insertContent({ type: 'codeBlock', attrs: { language: 'mermaid' }, content: [{ type: 'text', text: diagram }] }) },
  { id: 'embed', title: '网页片段', hint: '一小段能操作的 HTML', icon: Blocks, keys: 'embed html jiaohu jh wangye', group: '插入', open: 'embed' },
  { id: 'live', title: '连接器数据', hint: '从已连接的服务取数据，显示成表格、数字或图', icon: Plug, keys: 'live connector data api mcp lianjieqi ljq shuju sj', group: '数据', open: 'live' },
  { id: 'poll', title: '投票', hint: '每个人投自己的一票，能看到谁投了什么', icon: Vote, keys: 'poll vote choice question toupiao tp xuanze xz xuanzeti 选择题 选项 多选 单选', group: '一起决定', run: insertPoll },
  { id: 'gallery', title: '方案对比', hint: '几个方案并排放，请人选一个', icon: GalleryHorizontal, keys: 'gallery options compare fanganzu fangan fa bijiao', group: '一起决定', open: 'gallery' },
  { id: 'check', title: '验收项', hint: '请人判断通过还是驳回', icon: ClipboardCheck, keys: 'check verify review yanshou ys', group: '一起决定', open: 'check' },
  { id: 'records', title: '数据表', hint: '列有类型，能排序、筛选和合计，可以导入 CSV', icon: Sheet, keys: 'records data csv shujubiao sjb', group: '数据', open: 'records' },
  { id: 'chart', title: '图表', hint: '折线图或柱状图', icon: ChartLine, keys: 'chart graph line bar tubiao tb', group: '数据', open: 'chart' },
  { id: 'notes', title: '演讲者备注', hint: '放映时只出现在你的演讲者窗口', icon: MicVocal, keys: 'notes speaker beizhu bz yanjiang', group: '放映',
    run: chain => chain.insertContent([{ type: 'notes', attrs: { data: '{"text":""}' } }, { type: 'paragraph' }]).command(({ tr, dispatch }) => {
      let at = tr.selection.$from.before(1)
      while (at > 0 && tr.doc.resolve(at).nodeBefore?.type.name !== 'notes') at -= tr.doc.resolve(at).nodeBefore?.nodeSize ?? at
      if (dispatch && at > 0) tr.setSelection(NodeSelection.create(tr.doc, at - 1))
      return true
    }) },
]

/** The caret ends after a space, so the sentence goes on. A guessed day opens its calendar instead. */
export function insertDay(chain: ChainedCommands, value: string, ask = false) {
  if (ask) guessed.value = value
  return chain.insertContent([{ type: 'date', attrs: { value } }, { type: 'text', text: ' ' }])
}
export const dayCommands = (query: string): BlockCommand[] => findDays(query).map(({ label, value }) => ({
  id: 'day-' + value, title: showDay(value), hint: '插入 ' + value, icon: CalendarDays, keys: '', group: '日期', mark: label === '日期' ? undefined : label,
  run: chain => insertDay(chain, value),
}))

export function findCommands(query: string, extra: BlockCommand[] = []) {
  const text = query.trim().toLowerCase(), all = [...blockCommands, ...extra].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
  if (!text) return all
  // A title match outranks an alias that merely contains the letters.
  const rank = ({ title, keys }: BlockCommand) => title.toLowerCase().startsWith(text) ? 0 : title.toLowerCase().includes(text) ? 1
    : keys.split(' ').some(key => key.startsWith(text)) ? 2 : 3
  return [...dayCommands(text), ...all.map(item => ({ item, rank: rank(item) })).filter(entry => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank).map(entry => entry.item)]
}
const order: Group[] = ['日期', '基础', '插入', '一起决定', '数据', '放映']
