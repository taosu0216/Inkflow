import { useId, useRef, useState } from 'react'
import ChevronDown from 'kubai-icons-react/line/icons/chevron-down'
import { workspaceApi as api } from '../workspace-api'
import { said, type Ability } from './api'

function Tick({ label, checked, mixed, change }: { label?: string; checked: boolean; mixed?: boolean; change: (checked: boolean) => void }) {
  return <input type="checkbox" aria-label={label} checked={checked} ref={node => { if (node) node.indeterminate = !!mixed }}
    onChange={event => change(event.target.checked)} />
}

/** Which operations the owner's own assistants may use. A tick is the permission, and it is kept at once. */
export function Grant({ service, actions, reload }: { service: string; actions: Ability[]; reload: () => Promise<void> }) {
  const [query, search] = useState('')
  const [pending, expect] = useState<Record<string, boolean>>({})
  // A long list starts folded, so both kinds are in view at once.
  const [open, fold] = useState<Record<string, boolean>>({})
  const [error, report] = useState('')
  const queue = useRef(Promise.resolve()), waiting = useRef(0)
  const title = useId()
  const on = (ability: Ability) => pending[ability.id] ?? ability.agent

  function set(list: Ability[], value: boolean) {
    const ids = list.filter(ability => on(ability) !== value).map(ability => ability.id)
    if (!ids.length) return
    expect(now => ({ ...now, ...Object.fromEntries(ids.map(id => [id, value])) }))
    report('')
    waiting.current++
    // One after another, so what was clicked last is what stays.
    queue.current = queue.current.then(async () => {
      try {
        await api('services/' + service, 'PATCH', { actions: ids, agent: value })
      } catch (problem) {
        expect(now => Object.fromEntries(Object.entries(now).filter(([id]) => !ids.includes(id))))
        report('没有保存成功，已经退回。' + said(problem))
      }
      if (--waiting.current) return
      try {
        await reload()
        if (!waiting.current) expect({})
      } catch { /* What is shown is what was saved. */ }
    })
  }

  const word = query.trim().toLowerCase()
  const found = actions.filter(ability => !word || [ability.title, ability.name, ability.description].join(' ').toLowerCase().includes(word))
  const all = (list: Ability[]) => ({ checked: list.length > 0 && list.every(on), mixed: list.some(on) && !list.every(on), change: (value: boolean) => set(list, value) })
  const groups: [string, Ability[], string?][] = [
    ['只读取', found.filter(ability => ability.reads)], ['会改数据', found.filter(ability => !ability.reads), '会新建、修改或删除对方的数据'],
  ]

  return <div className="ink-grant">
    <p id={title}>AI 助手可以用的操作</p>
    <div className="ink-ops" data-long={actions.length > 7 || undefined} role="group" aria-labelledby={title}>
      <div className="ink-ops-top">
        <input type="search" aria-label="搜索操作" placeholder="搜索" value={query} onChange={event => search(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape' && query) { event.preventDefault(); event.stopPropagation(); search('') } }} />
        <label><Tick {...all(found)} />全选</label>
      </div>
      <div className="ink-ops-list">
        {groups.map(([name, list, note]) => {
          if (!list.length) return null
          const shown = !!word || (open[name] ?? actions.length <= 7), some = list.filter(on).length
          return <div key={name} role="group" aria-label={name}>
            <div className="ink-ops-head">
              <Tick label={'全选' + name} {...all(list)} />
              <button type="button" aria-expanded={shown} disabled={!!word} onClick={() => fold({ ...open, [name]: !shown })}>
                <span>{name}<small>{some ? some + ' / ' : ''}{list.length}</small></span>{note && <em>{note}</em>}<ChevronDown trigger="none" size={15} strokeWidth={1.9} />
              </button>
            </div>
            {shown && <ul>{list.map(ability => <li key={ability.id}>
              <label title={ability.description || undefined}><Tick checked={on(ability)} change={value => set([ability], value)} /><span>{ability.title}</span></label>
            </li>)}</ul>}
          </div>
        })}
        {!found.length && <p>没有找到。</p>}
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>
}
