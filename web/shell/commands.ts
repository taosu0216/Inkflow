// What the command panel can do. Each one is named as the list and the menus name it, and does what they do.
import { ArrowLeftRight, Bot, Folder, FolderInput, FolderPlus, Inbox, Layers, Pin, PinOff, Plug, Settings2, Trash2, Upload, type LucideIcon } from 'lucide-react'
import type { Kind } from './create'
import { latestFace, type Face } from './face'
import { kindIcons } from './kinds'
import type { Action, Aside } from './Sidebar'

const made: [Kind, string, LucideIcon][] = [['document', '新建文档', kindIcons.document], ['board', '新建白板', kindIcons.board],
  ['html', '新建网页', kindIcons.html], ['react', '新建应用', kindIcons.react], ['bundle', '上传 ZIP', Upload]]

/** Besides its name an action answers to these, as the entries of the insert menu do: pinyin initials, pinyin and English. */
const words: Record<string, string> = {
  '移到…': 'yd yidao move', 置顶: 'zd zhiding pin', 取消置顶: 'qxzd quxiaozhiding unpin', 复制一份: 'fzyf fuzhiyifen duplicate copy', 演示: 'ys yanshi present',
  版本: 'bb banben version history', 评论: 'pl pinglun comment', 显示所有评论: 'xssypl xianshisuoyoupinglun pinglun comments', 邀请协作: 'yqxz yaoqingxiezuo invite share', 发布: 'fb fabu publish', 更新发布: 'gxfb gengxinfabu publish',
  已发布: 'yfb yifabu publish', 复制公开链接: 'fzgklj fuzhigongkailianjie link copy', 新建文档: 'xjwd xinjianwendang wendang doc new', 新建白板: 'xjbb xinjianbaiban baiban board new',
  新建网页: 'xjwy xinjianwangye wangye html new', 新建应用: 'xjyy xinjianyingyong yingyong app react new', '上传 ZIP': 'sc sczip shangchuan upload', 新建项目: 'xjxm xinjianxiangmu xiangmu project new',
  连接器: 'ljq lianjieqi connector', '连接 AI 助手': 'ljaizs lianjiezhushou zhushou agent', Inbox: 'sjx shoujianxiang tongzhi', 设置: 'sz shezhi settings',
  切换空间: 'qhkj qiehuankongjian kongjian space', 最近删除: 'zjsc zuijinshanchu huishouzhan trash',
}

/** With `pages`, choosing it lists those instead. */
export type Command = Action & { keys?: string; pages?: Action[] }
type Place = { id: string; name: string }
const lead = (label: string, icon: LucideIcon, places: Place[], mark: LucideIcon, go: (id: string) => void): Command[] =>
  places.length ? [{ label, icon, run: () => {}, pages: places.map(({ id, name }) => ({ label: name, icon: mark, run: () => go(id) })) }] : []

/** The work on screen. Each one is looked up again when chosen, as the work may have changed under the panel. */
function ofWork(face: Face, leave: () => void): Action[] {
  const taken = (find: (now: Face) => { run: () => unknown } | undefined) => () => {
    leave()
    const now = latestFace()
    return now && find(now)?.run()
  }
  const row = (id: string) => face.rows.filter(item => item.id === id).map(({ label, icon }): Action => ({ label, icon,
    // A row of the list closes what it opened when pressed again. Asking for it here only opens it.
    run: taken(now => now.active === id ? undefined : now.rows.find(item => item.id === id)) }))
  const named = (from: 'actions' | 'commands', items: Action[]) => items.map(item => ({ ...item, run: taken(now => now[from]?.find(other => other.label === item.label)) }))
  return [...named('actions', face.actions.filter(item => item.label === '复制一份')), ...row('present'), ...row('versions'), ...named('commands', face.commands ?? [])]
}

/** A host leaves out what it has no place for, and what this person may not do. */
export function commands({ face, make, move, pin, addProject, open, settings, spaces, trash, leave = () => {} }: {
  face?: Face
  /** The projects the work on screen could go to. */
  move?: { elsewhere: Place[]; to: (project: string) => void }
  pin?: { on: boolean; toggle: () => void }
  spaces?: { others: Place[]; pick: (space: string) => void }
  trash?: () => void
  make: (kind: Kind) => void
  addProject?: () => void
  /** The panels about the space, for someone with an account. */
  open?: (panel: Aside) => void
  settings?: () => void
  /** Before anything about the work takes the person elsewhere. */
  leave?: () => void
}): Command[] {
  const shown = !face?.presenting
  return [
    ...shown && move ? lead('移到…', FolderInput, move.elsewhere, Folder, move.to) : [],
    ...shown && pin ? [{ label: pin.on ? '取消置顶' : '置顶', icon: pin.on ? PinOff : Pin, run: () => { leave(); pin.toggle() } }] : [],
    ...shown && face ? ofWork(face, leave) : [],
    ...made.map(([kind, label, icon]) => ({ label, icon, run: () => make(kind) })),
    ...addProject ? [{ label: '新建项目', icon: FolderPlus, run: addProject }] : [],
    ...open ? [
      { label: '连接器', icon: Plug, run: () => open('connections') },
      { label: '连接 AI 助手', icon: Bot, run: () => open('agents') },
      { label: 'Inbox', icon: Inbox, run: () => open('mentions') },
    ] : [],
    ...settings ? [{ label: '设置', icon: Settings2, run: settings }] : [],
    ...spaces ? lead('切换空间', ArrowLeftRight, spaces.others, Layers, spaces.pick) : [],
    ...trash ? [{ label: '最近删除', icon: Trash2, run: trash }] : [],
  ].map((command: Command) => ({ ...command, keys: words[command.label] }))
}
