import { Busy } from '../../../shell/Wait'
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { client, messageFor } from '../../../session'
import { DocumentContext, EmbedPreview } from '../blocks'
import { Photo } from '../review'
import type { Mode, PictureDraft } from './model'

/** Errors appear once the person has tried to apply. Uploads in flight hold the apply button back. */
export const FormContext = createContext<{ errors: Record<string, string>; busy: (change: number) => void }>({ errors: {}, busy: () => {} })
export type Update<T> = (change: (draft: T) => T) => void

type Control = { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }
export function Field({ label, at, hint, children }: { label: string; at?: string; hint?: string; children: (control: Control) => ReactNode }) {
  const id = useId(), error = useContext(FormContext).errors[at ?? '']
  const notes = [hint && id + 'h', error && id + 'e'].filter(Boolean).join(' ')
  return <div className="ink-field">
    <label htmlFor={id}>{label}</label>
    {children({ id, 'aria-invalid': !!error || undefined, 'aria-describedby': notes || undefined })}
    {hint && <small id={id + 'h'}>{hint}</small>}
    {error && <p id={id + 'e'} className="ink-form-error">{error}</p>}
  </div>
}

/** A message about a whole group, such as a list that is too short. */
export function Complaint({ at }: { at: string }) {
  const error = useContext(FormContext).errors[at]
  return error ? <p className="ink-form-error" data-wrong="" tabIndex={-1}>{error}</p> : null
}

export function Segments<T extends string>({ label, value, options, choose }: { label: string; value: T; options: [T, string][]; choose: (value: T) => void }) {
  const name = useId()
  return <div className="ink-segments" role="radiogroup" aria-label={label}>
    {options.map(([option, text]) => <label key={option}><input type="radio" name={name} checked={value === option} onChange={() => choose(option)} /><span>{text}</span></label>)}
  </div>
}

const largest = 4 * 1024 * 1024
export function Upload({ label, done }: { label: string; done: (src: string, name: string) => void }) {
  const { room } = useContext(DocumentContext)
  const { busy } = useContext(FormContext)
  const [state, report] = useState<{ sending?: boolean; problem?: string }>({})
  async function send(file: File) {
    if (!room) { report({ problem: '请先保存作品，再插入图片。' }); return }
    if (file.size > largest) { report({ problem: file.name + ' 超过 4 MiB，请压缩后再传。' }); return }
    report({ sending: true })
    busy(1)
    try {
      done((await client.uploadImage(room, new Uint8Array(await file.arrayBuffer()))).src, file.name)
      report({})
    } catch (error) { report({ problem: messageFor(error) }) } finally { busy(-1) }
  }
  return <div className="ink-upload-field">
    <label className="ink-filebutton"><Busy on={!!state.sending}>{label}</Busy>
      <input type="file" aria-label={label} accept="image/png,image/jpeg,image/webp,image/gif" disabled={state.sending} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void send(file)
      }} /></label>
    {state.problem && <p role="alert" className="ink-form-error">{state.problem}</p>}
  </div>
}

function Page({ html }: { html: string }) {
  const [shown, show] = useState(html)
  useEffect(() => { const timer = setTimeout(() => show(html), 400); return () => clearTimeout(timer) }, [html])
  return shown.trim() ? <EmbedPreview html={shown} height={150} demo /> : null
}

const modes: [Mode, string][] = [['text', '文字'], ['image', '图片'], ['html', '网页片段']]
/** One thing to look at: words, a picture or a piece of a page. Switching keeps what was typed in the others. */
export function PictureField({ name, at, draft, set, optional, hint }: { name: string; at: string; draft: PictureDraft; set: Update<PictureDraft>; optional?: boolean; hint: string }) {
  const { errors } = useContext(FormContext), error = errors[at], note = useId()
  const described = { 'aria-invalid': !!error || undefined, 'aria-describedby': error ? note : undefined }
  return <fieldset className="ink-picture">
    <legend>{name}</legend>
    <Segments label={name + '的形式'} value={draft.mode} options={optional ? [['none', '不放'], ...modes] : modes} choose={mode => set(old => ({ ...old, mode }))} />
    {draft.mode === 'text' && <textarea {...described} aria-label={name + '文字'} rows={3} placeholder={hint} value={draft.text} onChange={event => { const text = event.target.value; set(old => ({ ...old, text })) }} />}
    {draft.mode === 'image' && <div className="ink-thumb" data-wrong={error ? '' : undefined} tabIndex={error ? -1 : undefined}>
      {draft.image && <Photo src={draft.image} alt={draft.label || name} />}
      <Upload label={draft.image ? '换一张' : '选择图片'} done={image => set(old => ({ ...old, image, mode: 'image' }))} />
    </div>}
    {draft.mode === 'html' && <>
      <textarea {...described} aria-label={name + '网页代码'} className="ink-code-input" rows={4} spellCheck={false} placeholder="<button>示例按钮</button>"
        value={draft.html} onChange={event => { const html = event.target.value; set(old => ({ ...old, html })) }} />
      <Page html={draft.html} />
    </>}
    {error && <p id={note} className="ink-form-error">{error}</p>}
  </fieldset>
}
