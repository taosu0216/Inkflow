import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { X } from 'lucide-react'
import { readReviewBlock, type Gallery, type ReviewType } from '../../../../src/review'
import { titles } from '../review'
import { FormContext, type Update } from './fields'
import { GalleryForm } from './gallery'
import { CheckForm, type Design } from './check'
import { ChartForm } from './chart'
import { RecordsForm } from './records'
import { ImageForm, NotesForm } from './simple'
import { finish, fromData, parseRaw, problems, toData, withoutSpares, type Draft, type Drafts, type FormType } from './model'
import './forms.css'

type Props = {
  type: ReviewType; initial: object; apply: (data: string) => void; close: () => void
  /** The block is not in the document yet. */
  inserting?: boolean
  changed?: boolean; reload?: () => void
}

/** The dialog leaves the editor's own element, so keys, drags and pastes inside it never reach the text below. */
export function DataDialog(props: Props) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [host, settle] = useState<HTMLElement>()
  const [version, renew] = useState(0)
  useLayoutEffect(() => settle(anchor.current!.closest<HTMLElement>('.ink-native') ?? document.body), [])
  // Loading the newest content starts the form again from what the caller passes next.
  const reload = props.reload && (() => { props.reload!(); renew(count => count + 1) })
  return <><span ref={anchor} hidden />{host && createPortal(<FormDialog key={version} {...props} type={props.type as FormType} reload={reload} host={host} />, host)}</>
}

/** A check may compare against a choice made elsewhere in the same document. */
function galleries(host: HTMLElement): Design[] {
  const editor = (host.querySelector('.ink-paper .tiptap') as HTMLElement & { editor?: Editor } | null)?.editor
  const found: Design[] = []
  editor?.state.doc.descendants(node => {
    if (node.type.name !== 'gallery') return
    try {
      const block = readReviewBlock({ type: 'gallery', ...JSON.parse(node.attrs.data) }) as Gallery
      found.push({ id: block.id, question: block.question })
    } catch { /* A broken group cannot be chosen. */ }
  })
  return found
}

function Fields({ type, draft, update, host }: { type: FormType; draft: Draft; update: Update<any>; host: HTMLElement }): ReactNode {
  const [designs] = useState(() => galleries(host))
  const props = { draft: draft as any, update }
  switch (type) {
    case 'gallery': return <GalleryForm {...props} />
    case 'check': return <CheckForm {...props} designs={designs} />
    case 'chart': return <ChartForm {...props} />
    case 'records': return <RecordsForm {...props} />
    case 'image': return <ImageForm {...props} />
    case 'notes': return <NotesForm {...props} />
    default: return null
  }
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2)
function open(type: FormType, initial: object) {
  try {
    const draft: Draft = fromData(type, initial)
    return { draft, raw: null, problem: '', start: pretty(toData(type, draft)) }
  } catch (error) {
    // Content the form cannot show is still there to repair by hand.
    return { draft: fromData(type, {}) as Draft, raw: pretty(initial), problem: (error as Error).message, start: pretty(initial) }
  }
}

function FormDialog({ type, initial, apply, close, inserting, changed, reload, host }: Omit<Props, 'type'> & { type: FormType; host: HTMLElement }) {
  const dialog = useRef<HTMLDialogElement>(null), alive = useRef(false)
  const [first] = useState(() => open(type, initial))
  const [state, setState] = useState<{ draft: Draft; raw: string | null; problem: string }>(first)
  const bare = type === 'file' || type === 'live'
  const [advanced, show] = useState(bare || !!first.problem)
  const [tried, setTried] = useState(0)
  const [failure, fail] = useState('')
  const [leaving, leave] = useState(false)
  const [sending, setSending] = useState(0)
  const { draft, raw, problem } = state

  // Editing a field makes the advanced text follow the form again.
  const update = useCallback((change: (draft: any) => Draft) => { setState(old => ({ draft: change(old.draft), raw: null, problem: '' })); fail('') }, [])
  const busy = useCallback((change: number) => setSending(count => count + change), [])
  const errors = tried && !problem ? problems(type, draft as Drafts[typeof type]) : {}
  const count = Object.keys(errors).length
  const text = raw ?? (advanced ? pretty(toData(type, draft as Drafts[typeof type])) : '')
  const dirty = () => sending > 0 || (problem ? raw !== first.start : pretty(toData(type, draft as Drafts[typeof type])) !== first.start)

  function write(source: string) {
    const result = parseRaw(type, source)
    setState(old => 'draft' in result ? { draft: result.draft, raw: source, problem: '' } : { ...old, raw: source, problem: result.problem })
    fail('')
  }
  function submit(anyway: boolean) {
    leave(false)
    if (sending) { fail('图片还在上传，请稍等。'); return }
    if (problem) { show(true); fail('先改好「高级」里的内容，再应用。'); return }
    setTried(number => number + 1)
    if (Object.keys(problems(type, draft as Drafts[typeof type])).length) return
    const written = toData(type, draft as Drafts[typeof type])
    const result = finish(type, inserting && type === 'records' ? withoutSpares(written) : written)
    if ('problem' in result) { fail(result.problem); return }
    if (changed && !anyway) return
    apply(result.data)
    close()
  }
  const quit = () => { if (leaving) leave(false); else if (dirty()) leave(true); else close() }

  useLayoutEffect(() => {
    const node = dialog.current!
    alive.current = true
    node.showModal()
    ;(node.querySelector<HTMLElement>('[data-autofocus]') ?? node).focus()
    // Closing while still attached returns the keyboard to where it was.
    return () => { alive.current = false; node.close() }
  }, [])
  // Take the person to the first thing to fix.
  useEffect(() => {
    if (!tried) return
    const wrong = dialog.current?.querySelector<HTMLElement>('.ink-form-body :is([aria-invalid="true"], [data-wrong])')
    wrong?.scrollIntoView({ block: 'center' })
    wrong?.focus({ preventScroll: true })
  }, [tried])
  useEffect(() => { if (leaving) dialog.current?.querySelector<HTMLElement>('[data-stay]')?.focus() }, [leaving])

  function press(event: KeyboardEvent) {
    // Nothing typed here belongs to the editor or the page's shortcuts.
    event.stopPropagation()
    const composing = event.nativeEvent.isComposing || event.keyCode === 229, command = event.metaKey || event.ctrlKey
    if (event.key === 'Escape') { event.preventDefault(); if (!composing) quit() }
    else if (event.key === 'Enter' && composing) event.preventDefault()
    else if (command && (event.key === 'Enter' || event.key.toLowerCase() === 's')) { event.preventDefault(); submit(false) }
    else if (event.key === 'Enter' && (event.target as HTMLElement).matches('input[type="checkbox"], input[type="radio"]')) event.preventDefault()
  }

  const verb = inserting ? '插入' : '应用', label = (inserting ? '插入' : '编辑') + titles[type]
  return <dialog ref={dialog} className="ink-dialog ink-form-dialog" data-type={type} aria-label={label} tabIndex={-1} onKeyDown={press}
    // A cancelled file picker sends the same event from its input.
    onCancel={event => { event.stopPropagation(); if (event.target !== event.currentTarget) return; event.preventDefault(); quit() }}
    onClose={event => { if (event.target === event.currentTarget && alive.current && !event.currentTarget.open) { event.currentTarget.showModal(); if (dirty()) leave(true); else close() } }}
    onMouseDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) { event.preventDefault(); quit() } }}
    onClick={event => event.stopPropagation()} onPaste={event => event.stopPropagation()} onDrop={event => event.stopPropagation()}
    onDragStart={event => event.stopPropagation()} onDragOver={event => event.stopPropagation()}>
    <form noValidate onSubmit={(event: FormEvent) => { event.preventDefault(); event.stopPropagation(); submit(false) }}>
      <header className="ink-form-head"><h2>{label}</h2><button type="button" className="ink-icon" aria-label="关闭" title="关闭" onClick={quit}><X size={17} /></button></header>
      <div className="ink-form-body">
        <FormContext.Provider value={{ errors, busy }}>
          {problem && <p className="ink-form-note">下面「高级」里的内容还有错，改好之前表单暂时不能改。
            <button type="button" className="ink-link" onClick={() => setState(old => ({ ...old, raw: null, problem: '' }))}>放弃那边的改动</button></p>}
          <fieldset className="ink-form-fields" disabled={!!problem}><Fields type={type} draft={draft} update={update} host={host} /></fieldset>
        </FormContext.Provider>
        {/* Only what the form cannot show is edited as written. */}
        {(bare || !!problem) && <details className="ink-advanced" open={advanced} onToggle={event => show(event.currentTarget.open)}>
          <summary>高级</summary>
          <label>{bare ? '原始内容（JSON）' : '原始内容（JSON）。和上面的表单是同一份内容，改哪边都可以。'}
            {problem && <span role="alert" className="ink-form-error">{problem}</span>}
            <textarea className="ink-code-input" spellCheck={false} value={text} aria-label="原始内容（JSON）" aria-invalid={!!problem || undefined} onChange={event => write(event.target.value)} />
          </label>
        </details>}
      </div>
      {leaving ? <footer className="ink-form-foot" role="alertdialog" aria-label="放弃改动">
        <p>还有没应用的改动，要放弃吗？</p>
        <button type="button" data-stay="" onClick={() => leave(false)}>继续编辑</button>
        <button type="button" className="ink-danger" onClick={close}>放弃改动</button>
      </footer> : <footer className="ink-form-foot">
        {(failure || count > 0) && <p role="alert" className="ink-form-error">{failure || '有 ' + count + ' 处需要改，已经在对应的位置标出来了。'}</p>}
        {changed && <p role="status" className="ink-form-changed">别人刚改过这一块。</p>}
        <button type="button" onClick={quit}>取消</button>
        {changed ? <>
          <button type="button" disabled={!reload} onClick={reload}>载入最新内容</button>
          <button type="button" className="ink-main" onClick={() => submit(true)}>仍然应用</button>
        </> : <button type="submit" disabled={sending > 0}>{verb}</button>}
      </footer>}
    </form>
  </dialog>
}
