import type { ChainedCommands, Editor, JSONContent } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import {
  BookMarked, Blocks, CalendarDays, CalendarRange, ChartLine, Code, GalleryHorizontal, Gauge, Heading1, Heading2, Heading3, ImageIcon, Info,
  List, ListChecks, ListOrdered, MicVocal, Minus, Pilcrow, Plug, Quote, Sheet, Table2, Vote, Workflow, type LucideIcon,
} from 'lucide-react'
import type { ReviewType } from '../../../src/review'
import { insertPoll } from './Poll'
import { insertCalendar } from './calendar/insert'
import { insertData, insertTable } from './data/insert'
import { insertCompare } from './decide/Compare'
import { insertNotes } from './decide/Notes'
import { findDays, showDay } from './days'
import { blankFlow } from './flow'
import { fresh } from './fresh'

export type Insert = ReviewType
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
  /** A writing style, shown as one row of icons above the list. */
  strip?: boolean
  /** Left out of the list until someone types for it. */
  rare?: boolean
  /** Commands that only change the current block can also convert an existing one. */
  convert?: boolean
  active?: (editor: Editor) => boolean
  run?: (chain: ChainedCommands) => ChainedCommands
  open?: Insert
  /** What the dialog starts from, such as a connected service. */
  preset?: string
}

const heading = (level: 1 | 2 | 3, icon: LucideIcon, hint: string): BlockCommand => ({
  id: 'h' + level, title: '标题 ' + level, hint, icon, keys: `h${level} heading biaoti biaoti${level} bt${level}`, group: '基础', mark: '#'.repeat(level), convert: true, strip: true,
  active: editor => editor.isActive('heading', { level }), run: chain => chain.setHeading({ level }),
})

/** Writing styles first, then things to put in, decisions and data. All that people reach for fits without scrolling. */
export const blockCommands: BlockCommand[] = [
  { id: 'text', title: '正文', hint: '普通段落', icon: Pilcrow, keys: 'text paragraph zhengwen zw', group: '基础', convert: true, rare: true,
    active: editor => editor.isActive('paragraph') && !editor.isActive('listItem') && !editor.isActive('taskItem'), run: chain => chain.setParagraph() },
  heading(1, Heading1, '放映时另起一页'),
  heading(2, Heading2, '放映时另起一页'),
  heading(3, Heading3, '小节标题'),
  { id: 'task', title: '待办', hint: '@ 负责人，/ 写截止日期', icon: ListChecks, keys: 'todo task daiban db qingdan renwu 清单 任务', group: '基础', mark: '[ ]', convert: true, strip: true,
    active: editor => editor.isActive('taskList'), run: chain => chain.toggleTaskList() },
  { id: 'bullet', title: '无序列表', hint: '并列的几条', icon: List, keys: 'bullet list ul wuxu wx liebiao', group: '基础', mark: '-', convert: true, strip: true,
    active: editor => editor.isActive('bulletList'), run: chain => chain.toggleBulletList() },
  { id: 'number', title: '有序列表', hint: '有先后的步骤', icon: ListOrdered, keys: 'number ordered ol youxu yx liebiao', group: '基础', mark: '1.', convert: true, strip: true,
    active: editor => editor.isActive('orderedList'), run: chain => chain.toggleOrderedList() },
  { id: 'quote', title: '引用', hint: '别人的原话', icon: Quote, keys: 'quote yinyong yy', group: '基础', mark: '>', convert: true, strip: true,
    active: editor => editor.isActive('blockquote'), run: chain => chain.toggleBlockquote() },
  { id: 'code', title: '代码', hint: '按语言高亮，可以一键复制', icon: Code, keys: 'code daima dm 代码块', group: '基础', mark: '```', convert: true, strip: true,
    active: editor => editor.isActive('codeBlock'), run: chain => chain.toggleCodeBlock() },
  { id: 'divider', title: '分隔线', hint: '放映时另起一页', icon: Minus, keys: 'divider hr fenge fg fengexian 分割线', group: '基础', mark: '---', strip: true, run: chain => chain.setHorizontalRule() },
  { id: 'file', title: '图片和文件', hint: '也可以直接粘贴或拖进来', icon: ImageIcon, keys: 'image picture photo tupian tp file video audio pdf attachment upload wenjian wj shipin sp fujian fj yinpin 附件 上传 音频 视频 照片', group: '插入', open: 'file' },
  { id: 'table', title: '表格', hint: '自由填写的格子', icon: Table2, keys: 'table biaoge bg', group: '插入',
    active: editor => editor.isActive('table'), run: insertTable },
  { id: 'callout', title: '提示框', hint: '说明、建议或注意', icon: Info, keys: 'callout note tip warning tishi ts shuoming jianyi zhuyi gaoliang 高亮块', group: '插入', active: editor => editor.isActive('callout'),
    run: chain => chain.insertContent({ type: 'callout', attrs: { tone: 'note' }, content: [{ type: 'paragraph' }] }) },
  { id: 'mermaid', title: '流程图', hint: '一步一步画出来', icon: Workflow, keys: 'mermaid diagram flow liuchengtu lct huatu 画图', group: '插入',
    run: chain => { fresh.flow = true; return insertSelected(chain, { type: 'codeBlock', attrs: { language: 'mermaid' }, content: [{ type: 'text', text: blankFlow }] }) } },
  { id: 'cite', title: '来源', hint: '句子后面的小标签，指上去能看到原文', icon: BookMarked, keys: 'cite source citation reference laiyuan ly yinyong chuchu cc 引用来源 出处', group: '插入',
    run: chain => { fresh.cite = true; return chain.insertContent([{ type: 'cite' }, { type: 'text', text: ' ' }]) } },
  { id: 'embed', title: '网页片段', hint: '粘贴一段 HTML，直接能用', icon: Blocks, keys: 'embed html jiaohu jh wangye', group: '插入', rare: true, run: chain => { fresh.embed = true; return insertSelected(chain, { type: 'embed', content: [{ type: 'words' }] }) } },
  { id: 'poll', title: '投票', hint: '每个人投自己的一票，能看到谁投了什么', icon: Vote, keys: 'poll vote choice question toupiao tp xuanze xz xuanzeti 选择题 选项 多选 单选', group: '一起决定', run: insertPoll },
  { id: 'gallery', title: '方案对比', hint: '几个方案并排放，请人选一个', icon: GalleryHorizontal, keys: 'gallery options compare fanganzu fangan fa bijiao', group: '一起决定', run: insertCompare },
  { id: 'calendar', title: '日历', hint: '一段时间的格子，在里面记待办、指派给人', icon: CalendarRange, keys: 'calendar schedule rili rl riqi 日期 日程 排期 待办', group: '数据', run: insertCalendar },
  { id: 'records', title: '数据表', hint: '列有类型，能排序、筛选和合计，可以导入 CSV', icon: Sheet, keys: 'records data csv shujubiao sjb', group: '数据', run: insertData('records') },
  { id: 'chart', title: '图表', hint: '折线图或柱状图', icon: ChartLine, keys: 'chart graph line bar tubiao tb', group: '数据', run: insertData('chart') },
  { id: 'stats', title: '数字卡片', hint: '一排大数字，带涨跌和一句说明', icon: Gauge, keys: 'stats kpi number metric shuzi shuzikapian szkp sz zhibiao zb 指标', group: '数据', run: insertData('stats') },
  { id: 'live', title: '连接器数据', hint: '从已连接的服务取数据，显示成表格、数字或图', icon: Plug, keys: 'live connector data api mcp lianjieqi ljq shuju sj', group: '数据', open: 'live' },
  { id: 'notes', title: '演讲者备注', hint: '放映时只出现在你的演讲者窗口', icon: MicVocal, keys: 'notes speaker beizhu bz yanjiang', group: '放映', rare: true,
    run: insertNotes },
]

/** The block takes a line of its own and is selected, so it can take the keyboard at once. */
function insertSelected(chain: ChainedCommands, block: JSONContent) {
  return chain.insertContent([block, { type: 'paragraph' }]).command(({ tr, dispatch }) => {
    let end = tr.selection.$from.before(1)
    while (end > 0 && tr.doc.resolve(end).nodeBefore?.type.name !== block.type) end -= tr.doc.resolve(end).nodeBefore?.nodeSize ?? end
    if (dispatch && end > 0) tr.setSelection(NodeSelection.create(tr.doc, end - tr.doc.resolve(end).nodeBefore!.nodeSize))
    return true
  })
}

/** The caret ends after a space, so the sentence goes on. */
const insertDay = (chain: ChainedCommands, value: string) => chain.insertContent([{ type: 'date', attrs: { value } }, { type: 'text', text: ' ' }])
export const dayCommands = (query: string): BlockCommand[] => findDays(query).map(({ label, value }) => ({
  id: 'day-' + value, title: showDay(value), hint: '插入 ' + value, icon: CalendarDays, keys: '', group: '日期', mark: label === '日期' ? undefined : label,
  run: chain => insertDay(chain, value),
}))

export function findCommands(query: string, extra: BlockCommand[] = []) {
  // 「标题1」 and 「标题 1」 are the same words.
  const squeeze = (value: string) => value.toLowerCase().replace(/\s/g, '')
  const text = squeeze(query), all = [...blockCommands, ...extra].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
  // The row of icons comes first, so the arrow keys find it in one piece.
  if (!text) return all.filter(item => !item.rare).sort((a, b) => Number(!!b.strip) - Number(!!a.strip))
  // A title match outranks an alias that merely contains the letters.
  const rank = ({ title, keys }: BlockCommand) => squeeze(title).startsWith(text) ? 0 : squeeze(title).includes(text) ? 1
    : keys.split(' ').some(key => key.startsWith(text)) ? 2 : 3
  return [...dayCommands(text), ...all.map(item => ({ item, rank: rank(item) })).filter(entry => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank).map(entry => entry.item)]
}
const order: Group[] = ['日期', '基础', '插入', '一起决定', '数据', '放映']
