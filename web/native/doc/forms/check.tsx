import { useContext } from 'react'
import { Plus } from 'lucide-react'
import { Field, FormContext, PictureField, Segments, type Update } from './fields'
import type { CheckDraft } from './model'

export type Design = { id: string; question: string }

const judges: [CheckDraft['by'], string][] = [['person', '请人判断'], ['agent', '已经验证过'], ['gap', '没有验证']]

export function CheckForm({ draft, update, designs }: { draft: CheckDraft; update: Update<CheckDraft>; designs: Design[] }) {
  const { errors } = useContext(FormContext)
  const missing = draft.design && !designs.some(design => design.id === draft.design)
  return <>
    <Field label="要确认的事" at="claim">{control => <textarea {...control} data-autofocus rows={2} value={draft.claim} placeholder="例如：页面和选定的布局一致"
      onChange={event => { const claim = event.target.value; update(old => ({ ...old, claim })) }} />}</Field>
    <fieldset className="ink-field">
      <legend>谁来判断</legend>
      <Segments label="谁来判断" value={draft.by} options={judges} choose={by => update(old => ({ ...old, by }))} />
    </fieldset>
    <Field label={draft.by === 'gap' ? '为什么没有验证' : '补充说明'} at="reason">{control => <input {...control} value={draft.reason}
      onChange={event => { const reason = event.target.value; update(old => ({ ...old, reason })) }} />}</Field>
    {!designs.length && draft.compare === 'none' ? <button type="button" className="ink-add" onClick={() => update(old => ({ ...old, compare: 'own', before: old.before.mode === 'none' ? { ...old.before, mode: 'text' } : old.before }))}><Plus size={15} />和原来的设计对照</button> : <Field label="对照的设计" at="design">{control => <select {...control} value={draft.compare === 'design' ? 'design:' + draft.design : draft.compare}
      onChange={event => {
        const value = event.target.value
        update(old => value.startsWith('design:') ? { ...old, compare: 'design', design: value.slice(7) }
          : { ...old, compare: value as 'none' | 'own', design: '', before: value === 'own' && old.before.mode === 'none' ? { ...old.before, mode: 'text' } : old.before })
      }}>
      <option value="none">不对照</option>
      {designs.map(design => <option key={design.id} value={'design:' + design.id}>方案对比：{design.question}</option>)}
      {(missing || draft.compare === 'design' && !draft.design) && <option value={'design:' + draft.design}>{missing ? '找不到的方案对比（' + draft.design + '）' : '请选一个'}</option>}
      <option value="own">自己填文字或图片</option>
    </select>}</Field>}
    {draft.compare === 'own' && <PictureField name="设计" hint="原来定的样子" at="before" draft={draft.before} set={edit => update(old => ({ ...old, before: edit(old.before) }))} />}
    <PictureField name="实际结果" hint="实际看到的结果" at="after" optional draft={draft.after} set={edit => update(old => ({ ...old, after: edit(old.after) }))} />
    <Field label={'证据'} at="evidence">{control =>
      <textarea {...control} className="ink-code-input" rows={4} spellCheck={false} value={draft.evidence} placeholder="核对时看到的输出、日志或链接"
        aria-required={draft.by === 'agent' && draft.after.mode === 'none' || undefined}
        onChange={event => { const evidence = event.target.value; update(old => ({ ...old, evidence })) }} />}</Field>
    {errors.height && <p className="ink-form-error">{errors.height}</p>}
  </>
}
