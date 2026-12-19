import { useMemo, useState } from 'react'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import Add from 'kubai-icons-react/line/icons/file-plus'
import Pencil from 'kubai-icons-react/line/icons/pencil'
import Close from 'kubai-icons-react/line/icons/x'
import Check from 'kubai-icons-react/line/icons/check'
import Trash from 'kubai-icons-react/line/icons/trash'
import Save from 'kubai-icons-react/line/icons/save'
import { entry as entryFiles, sourcePathIssue } from '../../src/domain'
import type { StudioProps } from '../session'

function extensionsFor(path: string) {
  const language = path.endsWith('.md') ? markdown()
    : path.endsWith('.html') ? html()
      : path.endsWith('.css') ? css()
        : javascript({ jsx: true, typescript: true })
  return [language, EditorView.lineWrapping]
}

const prompts = { add: '新建文件', rename: '重命名文件', delete: '删除文件' }

export default function Source({ session, close }: { session: StudioProps; close: () => void }) {
  const { draft, change, busy, dirty, conflict, save, room } = session
  const [selected, select] = useState('')
  const [action, setAction] = useState<keyof typeof prompts>()
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const entry = entryFiles[draft.kind]
  const file = Object.hasOwn(draft.files, selected) ? selected : entry
  const files = Object.keys(draft.files)
  const extensions = useMemo(() => extensionsFor(file), [file])

  function open(next?: keyof typeof prompts) {
    setAction(next)
    setValue(next === 'rename' ? file : '')
    setError('')
  }

  function applyFile() {
    const name = value.trim()
    const next = { ...draft.files }
    if (action !== 'delete') {
      const issue = sourcePathIssue(name)
      if (issue === 'private') return setError('不能加入隐藏文件、私有凭证或依赖目录。')
      if (issue)
        return setError('文件名可用英文字母、数字、点、横线和下划线。斜线可分隔目录。')
      if (Object.hasOwn(next, name)) return setError('已有同名文件。')
      next[name] = action === 'rename' ? next[file] : ''
    }
    if (action !== 'add') {
      if (file === entry) return setError('入口文件需保留。')
      delete next[file]
    }
    select(action === 'delete' ? entry : name)
    change({ ...draft, files: next })
    open()
  }

  return <aside className="if-source" aria-label="编辑源码">
    <header className="if-head">
      <h2>编辑源码</h2>
      <small>{conflict ? '有新版本' : busy ? '保存中…' : dirty ? '待保存' : room ? '已保存' : '本地草稿'}</small>
      <button className="if-secondary" disabled={busy || conflict || (!dirty && !!room)} onClick={() => void save()}>
        <Save size={15} trigger="auto" />保存
      </button>
      <button className="if-icon" onClick={close} aria-label="关闭源码，查看作品" title="关闭源码，查看作品">
        <Close size={18} trigger="auto" />
      </button>
    </header>
    <div className="if-filebar">
      <select aria-label="项目文件" value={file} onChange={e => { select(e.target.value); open() }}>
        {files.map(path => <option key={path} value={path}>{path}{path === entry ? ' · 入口' : ''}</option>)}
      </select>
      <button className="if-icon" aria-label="新建文件" title="新建文件" disabled={files.length >= 32} onClick={() => open('add')}>
        <Add trigger="auto" size={18} />
      </button>
      <button className="if-icon" aria-label="重命名文件" title="重命名文件" disabled={file === entry} onClick={() => open('rename')}>
        <Pencil trigger="auto" size={17} />
      </button>
      <button className="if-icon" aria-label="删除文件" title="删除文件" disabled={file === entry} onClick={() => open('delete')}>
        <Trash trigger="auto" size={17} />
      </button>
    </div>
    {action && <form onSubmit={e => { e.preventDefault(); applyFile() }} className="if-filebar">
      {action === 'delete' ? <span>删除「{file}」？</span> :
        <input className="if-input" autoFocus onFocus={e => e.target.select()} value={value}
          maxLength={128} onChange={e => setValue(e.target.value)} aria-label={prompts[action]} placeholder="例如 styles.css" />}
      <button className="if-primary" type="submit"><Check size={16} trigger="auto" />{action === 'delete' ? '确认删除' : '确定'}</button>
      <button className="if-icon" type="button" aria-label="取消" onClick={() => open()}><Close size={17} trigger="auto" /></button>
      {error && <p role="alert">{error}</p>}
    </form>}
    <div className="if-code">
      <CodeMirror key={file} value={draft.files[file]} height="100%" extensions={extensions}
        basicSetup={{ foldGutter: false, highlightActiveLine: false }}
        onChange={value => change({ ...draft, files: { ...draft.files, [file]: value } })} />
    </div>
  </aside>
}
