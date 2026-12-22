import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, Plus } from 'lucide-react'
import type { Room } from '../../../../sdk/client'
import type { Live } from '../../../../src/review'
import ConnectionForm from '../../../ConnectionForm'
import ConnectionOAuth from '../../../ConnectionOAuth'
import type { RunTask, Space } from '../../../workspace-api'
import '../../../workspace.css'
import { Dialog } from '../blocks'
import { loadCatalog, type Catalog, type Operation } from './connections'
import { Connect } from './Setup'
import './live.css'

const personal: Space = { id: '', name: '', role: 'read', projects: [] }
export const kind = (item: Operation) => [item.workspace ? '空间' : '个人',
  item.live === 'yes' ? '' : item.live === 'confirm' ? '需要确认只查询' : '会改数据，不能放进文档'].filter(Boolean).join(' · ')

function Pick({ catalog, choose }: { catalog: Catalog; choose: (item: Operation) => void }) {
  const [query, search] = useState('')
  const word = query.trim().toLowerCase()
  const found = catalog.operations.filter(item => [item.name, item.description, item.service].join(' ').toLowerCase().includes(word))
  const services = [...new Set(found.map(item => item.service))]
  if (!catalog.operations.length) return <div className="ink-live-none-yet">
    <strong>还没有可用的连接器</strong>
    <p>连接器是一个查数据的操作，例如「查订单」。先连接一个服务，或添加一个操作。</p>
  </div>
  return <>
    <input type="search" aria-label="搜索操作" placeholder="搜索操作" autoFocus value={query} onChange={event => search(event.target.value)} />
    <div className="ink-live-operations">
      {services.map(service => <section key={service} aria-label={service}>
        <h3>{service}</h3>
        {found.filter(item => item.service === service).map(item => <button key={item.id} type="button" disabled={item.live === 'never'} onClick={() => choose(item)}>
          <span>{item.description || item.name}</span>
          <small>{item.description ? item.name + ' · ' : ''}{kind(item)}</small>
        </button>)}
      </section>)}
      {!found.length && <p className="ink-live-empty">没有找到。</p>}
    </div>
  </>
}

/** Choose an operation, fill in what it needs, and place it in the document.
 * `apply` receives the block as JSON without its type. `preset` is an operation chosen in a menu.
 * `initial` is the block whose operation is being replaced. */
export function LiveDialog({ room, preset, initial, close, apply }: {
  room?: Room; preset?: string; initial?: Live; close: () => void; apply: (data: string) => void
}) {
  const [catalog, show] = useState<Catalog>()
  const [chosen, choose] = useState(preset)
  const [adding, add] = useState<{ account?: string }>()
  const [busy, work] = useState(false)
  const [error, report] = useState('')
  const [notice, notify] = useState('')
  const run = useCallback<RunTask>(task => {
    work(true)
    report('')
    task().catch(problem => report(problem instanceof Error ? problem.message : '没有成功，请重试。')).finally(() => work(false))
  }, [])
  const reload = useCallback(async () => { if (room) show(await loadCatalog(room, true)) }, [room?.id, room?.key])
  useEffect(() => run(reload), [reload])
  const operation = catalog?.operations.find(item => item.id === chosen)
  const providers = catalog?.providers.filter(provider => !provider.unavailable) ?? []
  const connected = providers.filter(provider => provider.connected && !provider.expired)

  /** The form names what it saved. The newest operation with that name is the one. */
  function added(name?: string) {
    add(undefined)
    if (name) run(async () => {
      const next = await loadCatalog(room!, true)
      show(next)
      choose(next.operations.find(item => item.name === name)?.id)
    })
  }

  return <Dialog label="连接器数据" close={close}>
    <div className="ink-live-dialog">
      {!room ? <p role="alert">请先保存作品，再插入连接器数据。</p>
        : !catalog ? <p role="status">{error ? '' : '正在读取连接器…'}</p>
        : adding ? <div className="ink-space">
          <ConnectionForm space={catalog.space ?? personal} run={run} busy={busy} providers={providers} account={adding.account} done={added} />
        </div>
        : operation ? <>
          <button type="button" className="ink-live-back" onClick={() => { choose(undefined); report('') }}><ChevronLeft size={15} />换一个操作</button>
          <Connect key={operation.id} room={room} catalog={catalog} operation={operation} initial={initial} reload={reload}
            done={({ type: _, ...data }) => { apply(JSON.stringify(data)); close() }} close={close} />
        </> : <>
          {chosen && <p role="alert">选的连接器现在看不到了，请换一个。</p>}
          <Pick catalog={catalog} choose={item => { notify(''); choose(item.id) }} />
          {notice && <p role="status">{notice}</p>}
          {!!providers.length && <details className="ink-space" open={!catalog.operations.length || undefined}>
            <summary>连接一个服务</summary>
            <ConnectionOAuth providers={providers} run={run} busy={busy} notify={notify} reload={reload} />
            {connected.map(provider => <button key={provider.id} type="button" onClick={() => add({ account: provider.id })}>用 {provider.label} 添加操作</button>)}
          </details>}
          <button type="button" className="ink-live-add" onClick={() => add({})}><Plus size={15} />添加自定义操作</button>
        </>}
      {error && <p role="alert">{error}</p>}
      {!operation && !adding && <footer><button type="button" onClick={close}>取消</button></footer>}
    </div>
  </Dialog>
}
