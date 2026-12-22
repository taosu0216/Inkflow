// What the command panel can do. Each one is named as the list and the menus name it, and does what they do.
import { Bot, FolderPlus, Inbox, Plug, Settings2, Upload, type LucideIcon } from 'lucide-react'
import type { Kind } from './create'
import { latestFace, type Face } from './face'
import { kindIcons } from './kinds'
import type { Action, Aside } from './Sidebar'

const made: [Kind, string, LucideIcon][] = [['document', '新建文档', kindIcons.document], ['board', '新建白板', kindIcons.board],
  ['html', '新建网页', kindIcons.html], ['react', '新建应用', kindIcons.react], ['bundle', '上传 ZIP', Upload]]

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
export function commands({ face, make, addProject, open, settings, leave = () => {} }: {
  face?: Face
  make: (kind: Kind) => void
  addProject?: () => void
  /** The panels about the space, for someone with an account. */
  open?: (panel: Aside) => void
  settings?: () => void
  /** Before anything about the work takes the person elsewhere. */
  leave?: () => void
}): Action[] {
  return [
    ...face && !face.presenting ? ofWork(face, leave) : [],
    ...made.map(([kind, label, icon]) => ({ label, icon, run: () => make(kind) })),
    ...addProject ? [{ label: '新建项目', icon: FolderPlus, run: addProject }] : [],
    ...open ? [
      { label: '连接器', icon: Plug, run: () => open('connections') },
      { label: '连接 AI 助手', icon: Bot, run: () => open('agents') },
      { label: 'Inbox', icon: Inbox, run: () => open('mentions') },
    ] : [],
    ...settings ? [{ label: '设置', icon: Settings2, run: settings }] : [],
  ]
}
