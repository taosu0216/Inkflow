import { useContext, useId } from 'react'
import { Field, FormContext, PictureField, Segments, type Update } from './fields'
import type { CheckDraft } from './model'

export type Design = { id: string; question: string }

const judges: [string, string, string][] = [
  ['person', '请人判断', '看的人点「通过」或「驳回」。'],
  ['agent', '已经验证过', '写的人或助手核对过了，附上证据让别人能复查。'],
  ['gap', '没有验证', '还没法核对，写明原因，请人决定能不能接受。'],
]

export function CheckForm({ draft, update, designs }: { draft: CheckDraft; update: Update<CheckDraft>; designs: Design[] }) {
  const { errors } = useContext(FormContext), group = useId()
  const missing = draft.design && !designs.some(design => design.id === draft.design)
  return <>
    <Field label="要确认的事" at="claim">{control => <textarea {...control} data-autofocus rows={2} value={draft.claim} placeholder="例如：页面和选定的布局一致"
      onChange={event => { const claim = event.target.value; update(old => ({ ...old, claim })) }} />}</Field>
    <fieldset className="ink-judges">
      <legend>谁来判断</legend>
      {judges.map(([value, name, meaning]) => <label key={value} data-on={draft.by === value || undefined}>
        <input type="radio" name={group} checked={draft.by === value} aria-label={name} aria-describedby={group + value} onChange={() => update(old => ({ ...old, by: value }))} />
        <span><b>{name}</b><small id={group + value}>{meaning}</small></span>
      </label>)}
    </fieldset>
    <Field label={draft.by === 'gap' ? '原因（必填）' : '补充说明（可不填）'} at="reason">{control => <input {...control} value={draft.reason}
      onChange={event => { const reason = event.target.value; update(old => ({ ...old, reason })) }} />}</Field>
    <Field label="对照的设计" at="design">{control => <select {...control} value={draft.compare === 'design' ? 'design:' + draft.design : draft.compare}
      onChange={event => {
        const value = event.target.value
        update(old => value.startsWith('design:') ? { ...old, compare: 'design', design: value.slice(7) }
          : { ...old, compare: value as 'none' | 'own', design: '', before: value === 'own' && old.before.mode === 'none' ? { ...old.before, mode: 'text' } : old.before })
      }}>
      <option value="none">不对照</option>
      {designs.map(design => <option key={design.id} value={'design:' + design.id}>方案组：{design.question}</option>)}
      {(missing || draft.compare === 'design' && !draft.design) && <option value={'design:' + draft.design}>{missing ? '找不到的方案组（' + draft.design + '）' : '请选一个'}</option>}
      <option value="own">自己填文字或图片</option>
    </select>}</Field>
    {draft.compare === 'own' && <PictureField name="设计" hint="原来定的样子" at="before" draft={draft.before} set={edit => update(old => ({ ...old, before: edit(old.before) }))} />}
    <PictureField name="实际结果" hint="实际看到的结果" at="after" optional draft={draft.after} set={edit => update(old => ({ ...old, after: edit(old.after) }))} />
    <Field label={draft.by === 'agent' && draft.after.mode === 'none' ? '证据（必填）' : '证据（可不填）'} at="evidence">{control =>
      <textarea {...control} className="ink-code-input" rows={4} spellCheck={false} value={draft.evidence} placeholder="核对时看到的输出、日志或链接"
        aria-required={draft.by === 'agent' && draft.after.mode === 'none' || undefined}
        onChange={event => { const evidence = event.target.value; update(old => ({ ...old, evidence })) }} />}</Field>
    {errors.height && <p className="ink-form-error">{errors.height}</p>}
  </>
}
