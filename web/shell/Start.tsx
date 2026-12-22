import { lazy, Suspense, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import Document from 'kubai-icons-react/icons/file-text'
import Board from 'kubai-icons-react/icons/shapes'
import Page from 'kubai-icons-react/icons/app-window'
import App from 'kubai-icons-react/icons/atom'
import Folder from 'kubai-icons-react/icons/folder'
import type { Project } from '../../src/domain'
import { StartAccount } from '../login/Entry'
import { commands } from './commands'
import { create, type Kind } from './create'
import { MARK } from './home/mark.js'
import { usePalette } from './summon'
import { Sheet } from './Sheet'
import { Mentions, type Aside } from './Sidebar'
import './home/entries.css'
import './start.css'

const WorkspacePanel = lazy(() => import('../WorkspacePanel'))
const Settings = lazy(() => import('./Settings'))

const kinds = [
  ['document', '文档', Document, '#eb5a36'], ['board', '白板', Board, '#e59a08'], ['html', '网页', Page, '#109a74'],
  ['react', '应用', App, '#e8476a'], ['bundle', '上传 ZIP', Folder, '#4a525c'],
] as const
const tabs = [['works', '作品'], ['people', '成员'], ['connections', '连接器'], ['agents', '连接 AI 助手']] as const
const none: Project = { title: '', kind: 'html', files: {} }

/** Where new works begin, and where someone who has works finds them. */
export default function Start() {
  const [note, tell] = useState<{ text: string; failed?: boolean }>()
  const [known, meet] = useState(() => new URLSearchParams(location.search).get('open') === 'workspace')
  const [visit, returned] = useState(0)
  const [tab, turn] = useState<typeof tabs[number][0]>('works')
  const [over, show] = useState<'mentions' | 'settings'>()
  const [Palette, closePalette] = usePalette()
  const make = (kind: Kind) => void create(kind, (text, failed) => tell({ text, failed }))
  // The panels of the space are tabs of this page. The keyboard goes along.
  const open = (name: Aside) => {
    if (name === 'mentions') return show(name)
    flushSync(() => turn(name))
    document.querySelector<HTMLElement>('.ink-start .ink-tabs [aria-pressed="true"]')?.focus()
  }
  // Looking at this page never creates an account.
  useEffect(() => {
    if (!known) void fetch('/api/rooms').then(response => { if (response.ok) meet(true) }, () => {})
  }, [known, visit])
  // The browser may restore this page from memory after Back.
  useEffect(() => {
    const back = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      tell(undefined)
      returned(n => n + 1)
    }
    addEventListener('pageshow', back)
    return () => removeEventListener('pageshow', back)
  }, [])
  return <div className="ink-start if-ui">
    <a className="ink-brand" href="/"><svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path fill="currentColor" d={MARK} /></svg>inkFlow</a>
    <StartAccount />
    <main>
      <h1>开一张新的</h1>
      <div className="quick">
        {kinds.map(([kind, name, Icon, color]) => <button key={kind} type="button" disabled={!!note && !note.failed}
          title={kind === 'bundle' ? '整个前端应用打成一个 ZIP，直接打开' : undefined}
          onClick={() => make(kind)}>
          <Icon className="g" size={42} color={color} trigger="auto" />{name}
        </button>)}
      </div>
      {note && <p role={note.failed ? 'alert' : 'status'}>{note.text}</p>}
      {known && <Suspense fallback={null}>
        <section aria-label="空间与项目">
          <div className="ink-tabs">{tabs.map(([id, name]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => turn(id)}>{name}</button>)}</div>
          <WorkspacePanel key={visit} tab={tab} project={none} change={() => {}} />
        </section>
      </Suspense>}
    </main>
    {Palette && <Palette close={closePalette} commands={commands({ make, open: known ? open : undefined, settings: known ? () => show('settings') : undefined })} />}
    {over === 'mentions' && <Sheet center title="Inbox" close={() => show(undefined)}><Mentions /></Sheet>}
    {over === 'settings' && <Suspense fallback={null}><Settings part="account" close={() => show(undefined)} /></Suspense>}
  </div>
}
