import { useContext, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from 'lucide-react'
import { Complaint, Field, FormContext, PictureField, type Update } from './fields'
import { limits, newOption, type GalleryDraft, type OptionDraft } from './model'

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function GalleryForm({ draft, update }: { draft: GalleryDraft; update: Update<GalleryDraft> }) {
  const { errors } = useContext(FormContext)
  const dragged = useRef(''), [over, hover] = useState('')
  const change = (key: string, edit: (option: OptionDraft) => OptionDraft) =>
    update(old => ({ ...old, options: old.options.map(option => option.key === key ? edit(option) : option) }))
  const reorder = (from: number, to: number) => update(old => ({ ...old, options: move(old.options, from, to) }))
  function drop(target: string) {
    const from = draft.options.findIndex(option => option.key === dragged.current), to = draft.options.findIndex(option => option.key === target)
    if (from >= 0 && to >= 0 && from !== to) reorder(from, to)
    dragged.current = ''
    hover('')
  }
  return <>
    <Field label="问题" at="question" hint="看的人要在几个方案里选一个。">{control => <input {...control} data-autofocus value={draft.question}
      placeholder="例如：设置页用哪种布局？" onChange={event => { const question = event.target.value; update(old => ({ ...old, question })) }} />}</Field>
    <ol className="ink-cards">
      {draft.options.map((option, index) => {
        const name = '第 ' + (index + 1) + ' 个方案', recommended = !!option.id && draft.recommend === option.id
        return <li key={option.key} className="ink-card" aria-label={name} data-over={over === option.key || undefined}
          onDragOver={event => { if (dragged.current) { event.preventDefault(); hover(option.key) } }}
          onDrop={event => { if (dragged.current) { event.preventDefault(); drop(option.key) } }}>
          <header>
            <span className="ink-grip" draggable title="拖动调整顺序" onDragEnd={() => { dragged.current = ''; hover('') }} onDragStart={event => {
              dragged.current = option.key
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', option.label)
              event.dataTransfer.setDragImage(event.currentTarget.closest('li')!, 20, 20)
            }}><GripVertical size={15} /></span>
            <b>{name}</b>
            <label className="ink-tick"><input type="checkbox" checked={recommended} disabled={!option.id}
              onChange={event => { const recommend = event.target.checked ? option.id : ''; update(old => ({ ...old, recommend })) }} />标为推荐</label>
            <button type="button" className="ink-icon" aria-label={'上移' + name} title="上移" disabled={index === 0} onClick={() => reorder(index, index - 1)}><ArrowUp size={15} /></button>
            <button type="button" className="ink-icon" aria-label={'下移' + name} title="下移" disabled={index === draft.options.length - 1} onClick={() => reorder(index, index + 1)}><ArrowDown size={15} /></button>
            <button type="button" className="ink-icon" aria-label={'删除' + name} title={draft.options.length <= 2 ? '至少要两个方案' : '删除'} disabled={draft.options.length <= 2}
              onClick={() => update(old => ({ ...old, options: old.options.filter(item => item.key !== option.key), recommend: recommended ? '' : old.recommend }))}><Trash2 size={15} /></button>
          </header>
          <div className="ink-card-body">
            <div>
              <Field label="名称" at={'options.' + index + '.label'}>{control => <input {...control} value={option.label} placeholder={['例如：左侧导航', '例如：顶部标签'][index] ?? '方案名称'}
                onChange={event => { const label = event.target.value; change(option.key, old => ({ ...old, label })) }} />}</Field>
              <Field label="说明（可不填）" at={'options.' + index + '.note'}>{control => <textarea {...control} rows={2} value={option.note}
                placeholder="好处和代价" onChange={event => { const note = event.target.value; change(option.key, old => ({ ...old, note })) }} />}</Field>
            </div>
            <PictureField name="内容" hint="写下这个方案的做法" at={'options.' + index + '.content'} draft={option.picture}
              set={edit => change(option.key, old => ({ ...old, picture: edit(old.picture) }))} />
          </div>
        </li>
      })}
    </ol>
    <Complaint at="options" />
    {errors.options === undefined && draft.recommend && !draft.options.some(option => option.id === draft.recommend) &&
      <p className="ink-form-error">推荐的方案已经不在了。<button type="button" onClick={() => update(old => ({ ...old, recommend: '' }))}>取消推荐</button></p>}
    <button type="button" className="ink-add" disabled={draft.options.length >= limits.options}
      onClick={() => update(old => ({ ...old, options: [...old.options, newOption()] }))}><Plus size={15} />添加方案</button>
  </>
}
