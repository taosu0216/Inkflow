import { useMemo, useState } from 'react'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import Close from 'kubai-icons-react/line/icons/x'
import Save from 'kubai-icons-react/line/icons/save'
import Files from './Files'
import { entry as entryFiles } from '../../src/domain'
import type { StudioProps } from '../session'

function extensionsFor(path: string) {
  const language = path.endsWith('.md') ? markdown()
    : path.endsWith('.html') ? html()
      : path.endsWith('.css') ? css()
        : javascript({ jsx: true, typescript: true })
  return [language, EditorView.lineWrapping]
}

export default function Source({ session, close }: { session: StudioProps; close: () => void }) {
  const { draft, change, busy, dirty, conflict, save, room } = session
  const [selected, select] = useState('')
  const entry = entryFiles[draft.kind]
  const file = Object.hasOwn(draft.files, selected) ? selected : entry
  const extensions = useMemo(() => extensionsFor(file), [file])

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
    <div className="if-work">
      <Files files={draft.files} entry={entry} selected={file} select={select}
        change={(files, selected) => { select(selected); change({ ...draft, files }) }} />
      <div className="if-code">
        <CodeMirror key={file} value={draft.files[file]} height="100%" extensions={extensions}
          basicSetup={{ foldGutter: false, highlightActiveLine: false }}
          onChange={value => change({ ...draft, files: { ...draft.files, [file]: value } })} />
      </div>
    </div>
  </aside>
}
