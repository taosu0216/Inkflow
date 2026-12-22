import { useContext } from 'react'
import { Photo } from '../review'
import { Field, FormContext, Upload, type Update } from './fields'
import type { ImageDraft, NotesDraft } from './model'

export function NotesForm({ draft, update }: { draft: NotesDraft; update: Update<NotesDraft> }) {
  return <Field label="备注" at="text" hint={'放映时只有你看得到。' + draft.text.length + ' / 4000 字'}>{control =>
    <textarea {...control} data-autofocus className="ink-notes-input" placeholder="写下讲到这里要说的话" value={draft.text} onChange={event => { const text = event.target.value; update(old => ({ ...old, text })) }} />}</Field>
}

export function ImageForm({ draft, update }: { draft: ImageDraft; update: Update<ImageDraft> }) {
  const { errors } = useContext(FormContext)
  const set = (name: 'alt' | 'caption' | 'width', value: string) => update(old => ({ ...old, [name]: value }))
  return <>
    <div className="ink-thumb ink-thumb-large">
      {draft.src && <Photo src={draft.src} alt={draft.alt || '图片'} />}
      <Upload label={draft.src ? '换一张' : '选择图片'} done={src => update(old => ({ ...old, src }))} />
      {errors.src && <p className="ink-form-error" data-wrong="" tabIndex={-1}>{errors.src}</p>}
    </div>
    <Field label="替代文字" at="alt" hint="看不见图片的人靠它了解内容。">{control => <input {...control} data-autofocus value={draft.alt} onChange={event => set('alt', event.target.value)} />}</Field>
    <Field label="图注（可不填）" at="caption">{control => <input {...control} value={draft.caption} onChange={event => set('caption', event.target.value)} />}</Field>
    <Field label="宽度（像素，可不填）" at="width" hint="留空就用图片本来的大小。">{control => <input {...control} className="ink-short" inputMode="numeric" value={draft.width} onChange={event => set('width', event.target.value)} />}</Field>
  </>
}
