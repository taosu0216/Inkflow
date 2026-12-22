import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import Chevron from 'kubai-icons-react/line/icons/chevron-right'
import Folder from 'kubai-icons-react/line/icons/folder'
import FolderOpen from 'kubai-icons-react/line/icons/folder-open'
import FileCode from 'kubai-icons-react/line/icons/file-code'
import FileText from 'kubai-icons-react/line/icons/file-text'
import FileType from 'kubai-icons-react/line/icons/file-type'
import Braces from 'kubai-icons-react/line/icons/braces'
import File from 'kubai-icons-react/line/icons/file'
import Add from 'kubai-icons-react/line/icons/file-plus'
import Pencil from 'kubai-icons-react/line/icons/pencil'
import Trash from 'kubai-icons-react/line/icons/trash'
import { sourcePathIssue } from '../../src/domain'
import './files.css'

type Branch = { folders: Map<string, Branch>; files: string[] }
const collator = new Intl.Collator('en', { numeric: true })
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

function grow(paths: string[]) {
  const root: Branch = { folders: new Map(), files: [] }
  for (const path of [...paths].sort(collator.compare)) {
    let at = root
    for (const part of path.split('/').slice(0, -1)) {
      if (!at.folders.has(part)) at.folders.set(part, { folders: new Map(), files: [] })
      at = at.folders.get(part)!
    }
    at.files.push(path)
  }
  return root
}

const looks: [RegExp, typeof File, string][] = [
  [/\.[cm]?tsx?$/, FileCode, 'ts'], [/\.[cm]?jsx?$/, FileCode, 'js'], [/\.html?$/, FileCode, 'html'],
  [/\.css$/, FileType, 'css'], [/\.json$/, Braces, 'json'], [/\.(md|txt)$/, FileText, 'text'],
]

type Props = {
  files: Record<string, string>
  entry: string
  selected: string
  select: (path: string) => void
  change: (files: Record<string, string>, selected: string) => void
}

/** The files of a work as a tree. A file is added, renamed and deleted where it stands. */
export default function Files({ files, entry, selected, select, change }: Props) {
  const paths = Object.keys(files), root = useMemo(() => grow(paths), [paths.join('\n')])
  const [closed, close] = useState<ReadonlySet<string>>(new Set())
  const [task, begin] = useState<{ type: 'add' | 'rename' | 'delete'; path: string }>()
  const [error, report] = useState('')
  const start = (type: 'add' | 'rename' | 'delete', path: string) => { report(''); begin({ type, path }) }
  const end = () => { report(''); begin(undefined) }

  function name(value: string) {
    const from = task!.type === 'rename' ? task!.path : '', to = value.trim()
    if (!to || to === from || to.endsWith('/')) return end()
    const issue = sourcePathIssue(to)
    if (issue === 'private') return report('不能加入隐藏文件、私有凭证或依赖目录。')
    if (issue) return report('只能用英文字母、数字、点、横线和下划线。用斜线分文件夹。')
    if (Object.hasOwn(files, to)) return report('已有同名文件。')
    const next = { ...files, [to]: from ? files[from] : '' }
    if (from) delete next[from]
    close(new Set([...closed].filter(folder => !to.startsWith(folder))))
    change(next, to)
    end()
  }
  function remove(path: string) {
    const next = { ...files }
    delete next[path]
    change(next, path === selected ? entry : selected)
    end()
  }

  const field = (depth: number, value: string, label: string) => <li>
    <form className="if-file is-editing" style={{ '--depth': depth } as object} onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      name(String(new FormData(event.currentTarget).get('name')))
    }}>
      <File size={16} />
      <input name="name" autoFocus autoComplete="off" spellCheck={false} maxLength={128} defaultValue={value} aria-label={label} placeholder="例如 styles.css"
        onFocus={event => event.target.setSelectionRange(folderOf(value).length, value.lastIndexOf('.') > folderOf(value).length ? value.lastIndexOf('.') : value.length)}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); end() } }}
        onChange={() => report('')} onBlur={end} />
    </form>
    {error && <p role="alert">{error}</p>}
  </li>

  function row(path: string, depth: number): ReactNode {
    if (task?.path === path && task.type === 'rename') return <FieldKey key={path}>{field(depth, path, '重命名文件')}</FieldKey>
    if (task?.path === path && task.type === 'delete') return <li key={path}>
      <div className="if-file is-asking" role="group" aria-label={`删除 ${path}？`} style={{ '--depth': depth } as object}>
        <Trash size={16} /><span title={path}>{nameOf(path)}</span>
        <button autoFocus className="if-danger" onClick={() => remove(path)}>删除</button><button onClick={end}>取消</button>
      </div>
    </li>
    const [, Icon, tone] = looks.find(([test]) => test.test(path)) ?? [, File, 'text'] as const
    return <li key={path}>
      <div className="if-file" data-on={path === selected || undefined} style={{ '--depth': depth } as object}>
        <button className="if-file-name" aria-current={path === selected || undefined} title={path} onClick={() => select(path)}
          onDoubleClick={() => { if (path !== entry) start('rename', path) }}>
          <Icon size={16} data-tone={tone} /><span>{nameOf(path)}</span>
        </button>
        {path === entry ? <small title="作品从这个文件开始运行">入口</small> : <>
          <button aria-label={'重命名 ' + path} title="重命名" onClick={() => start('rename', path)}><Pencil size={14} trigger="auto" /></button>
          <button aria-label={'删除 ' + path} title="删除" onClick={() => start('delete', path)}><Trash size={14} trigger="auto" /></button>
        </>}
      </div>
    </li>
  }
  function branch(at: Branch, base: string, depth: number): ReactNode {
    return <>
      {[...at.folders].map(([part, inner]) => {
        const path = base + part + '/', open = !closed.has(path)
        return <li key={path}>
          <div className="if-file" style={{ '--depth': depth } as object}>
            <button className="if-file-name is-folder" aria-expanded={open} title={path} onClick={() => {
              const next = new Set(closed)
              if (!next.delete(path)) next.add(path)
              close(next)
            }}><Chevron size={14} />{open ? <FolderOpen size={16} /> : <Folder size={16} />}<span>{part}</span></button>
          </div>
          {open && <ul>{branch(inner, path, depth + 1)}</ul>}
        </li>
      })}
      {at.files.map(path => row(path, depth))}
    </>
  }

  return <nav className="if-files" aria-label="项目文件">
    <header>
      <span>文件</span>
      <button className="if-icon" aria-label="新建文件" title={paths.length >= 32 ? '最多 32 个文件' : '新建文件'} disabled={paths.length >= 32} onClick={() => start('add', '')}>
        <Add trigger="auto" size={16} />
      </button>
    </header>
    <ul>
      {task?.type === 'add' && field(0, folderOf(selected), '新建文件')}
      {branch(root, '', 0)}
    </ul>
  </nav>
}
const FieldKey = ({ children }: { children: ReactNode }) => children
