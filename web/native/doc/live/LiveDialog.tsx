import { Rows } from '../../../shell/Wait'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, Plug } from 'lucide-react'
import type { Room } from '../../../../sdk/client'
import type { Live } from '../../../../src/review'
import ConnectionForm from '../../../ConnectionForm'
import { AddService } from '../../../connect/AddService'
import { accountLine, loadServices, type Listing } from '../../../connect/api'
import { ServiceIcon } from '../../../connect/icons'
import { focusQuietly, Tile } from '../../../connect/Tile'
import ConnectionOAuth from '../../../ConnectionOAuth'
import type { RunTask, Space } from '../../../workspace-api'
import '../../../workspace.css'
import { Dialog } from '../blocks'
import { loadCatalog, type Catalog, type Operation } from './connections'
import { Connect } from './Setup'
import './live.css'

const personal: Space = { id: '', name: '', role: 'read', projects: [] }

/** The operations of one connected account. */
function Operations({ operations, choose }: { operations: Operation[]; choose: (item: Operation) => void }) {
  const [query, search] = useState('')
  const word = query.trim().toLowerCase()
  // What the service says changes data has no place in a document, so it is not listed at all.
  const usable = operations.filter(item => item.live !== 'never')
  const found = usable.filter(item => [item.name, item.title, item.note, item.description].join(' ').toLowerCase().includes(word))
  // A large service shows its most used few until something is typed.
  const top = word ? [] : found.filter(item => item.featured)
  const shown = top.length ? top : found
  return <>
    <input type="search" aria-label="搜索操作" placeholder="搜索操作" autoFocus value={query} onChange={event => search(event.target.value)} />
    <div className="ink-live-operations">
      {shown.map(item => <button key={item.id} type="button" onClick={() => choose(item)}>
        <span>{item.title || item.description || item.name}</span>
        <small>{[item.live !== 'yes' && '需要确认只查询', item.note || item.description].filter(Boolean).join(' · ')}</small>
      </button>)}
      {shown.length < found.length && <p className="ink-live-empty">另有 {found.length - shown.length} 项，输入名字可以搜到。</p>}
      {!found.length && <p className="ink-live-empty">{word ? '没有找到。' : '没有能放进文档的操作。'}</p>}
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
  const [listing, keep] = useState<Listing>()
  const [at, open] = useState<string>()
  const box = useRef<HTMLDivElement>(null)
  const run = useCallback<RunTask>(task => {
    work(true)
    report('')
    task().catch(problem => report(problem instanceof Error ? problem.message : '没有成功，请重试。')).finally(() => work(false))
  }, [])
  const reload = useCallback(async () => {
    if (!room) return
    const next = await loadCatalog(room, true)
    keep(await loadServices(next.space?.id).catch(() => undefined))
    show(next)
  }, [room?.id, room?.key])
  useEffect(() => run(reload), [reload])
  // The window opens on its own content, not on 取消, and then on the first square.
  useEffect(() => {
    const now = document.activeElement
    if (!box.current?.contains(now) || now?.closest('footer')) box.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const now = document.activeElement
    if (catalog && (now === box.current || now === document.body || now?.closest('footer'))) focusQuietly(box.current?.querySelector<HTMLElement>('.ink-tile'))
  }, [!!catalog])
  const operation = catalog?.operations.find(item => item.id === chosen)
  // The squares stand as in the panel: your own accounts, then what members of the space share, then the rest.
  const own = listing?.services.filter(service => !service.closing) ?? []
  const lent = (catalog?.operations ?? []).filter(item => item.account && !own.some(service => service.id === item.account))
  const accounts = [
    ...own.map(service => ({ id: service.id, name: service.name, brand: service.service, line: accountLine(service, own), expired: service.expired })),
    ...lent.filter((item, index) => lent.findIndex(other => other.account === item.account) === index)
      .map(item => ({ id: item.account!, name: item.service, brand: item.brand ?? '', line: undefined, expired: false })),
  ]
  const custom = catalog?.operations.filter(item => !item.account) ?? []
  const account = accounts.find(item => item.id === at)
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
    <div className="ink-live-dialog" ref={box} tabIndex={-1}>
      {!room ? <p role="alert">请先保存作品，再插入连接器数据。</p>
        : !catalog ? error ? null : <Rows label="正在读取连接器" shape="tiles" count={6} />
        : adding ? <div className="ink-space">
          <ConnectionForm space={catalog.space ?? personal} run={run} busy={busy} providers={providers} account={adding.account} done={added} />
        </div>
        : operation ? <>
          <button type="button" className="ink-live-back" onClick={() => { open(operation.account); choose(undefined); report('') }}><ChevronLeft size={15} />换一个操作</button>
          <Connect key={operation.id} room={room} catalog={catalog} operation={operation} initial={initial} reload={reload}
            done={({ type: _, ...data }) => { apply(JSON.stringify(data)); close() }} close={close} />
        </> : account ? <>
          <button type="button" className="ink-live-back" autoFocus onClick={() => open(undefined)}><ChevronLeft size={15} />{account.name}</button>
          <Operations operations={catalog.operations.filter(item => item.account === account.id)} choose={item => { notify(''); choose(item.id) }} />
        </> : <>
          {chosen && <p role="alert">选的连接器现在看不到了，请换一个。</p>}
          <div className="ink-space">
            {(accounts.length > 0 || custom.length > 0) && <div className="ink-connected" role="group" aria-label="已连接">
              <h3>已连接</h3>
              <ul className="ink-tiles">
                {accounts.map(item => <Tile key={item.id} name={item.name} account={item.line} expired={item.expired}
                  mark={<ServiceIcon service={item.brand} name={item.name} />} press={() => open(item.id)} />)}
                {custom.map(item => <Tile key={item.id} name={item.name} mark={<Plug className="ink-mark" strokeWidth={1.75} />} press={() => choose(item.id)} />)}
              </ul>
            </div>}
            <div className="ink-adding" role="group" aria-label="添加">
              <h3>添加</h3>
              {/* A new account goes straight on to what it can do. */}
              <AddService offers={listing?.offers} done={id => run(async () => { await reload(); open(id) })} />
            </div>
            {notice && <p role="status">{notice}</p>}
            <div className="ink-live-more-ways">
              <button type="button" className="ink-quiet" onClick={() => add({})}>自定义接口</button>
            </div>
            {!!providers.length && <details>
              <summary>站点登记的账户</summary>
              <ConnectionOAuth providers={providers} run={run} busy={busy} notify={notify} reload={reload} />
              {connected.map(provider => <button key={provider.id} type="button" onClick={() => add({ account: provider.id })}>用 {provider.label} 添加操作</button>)}
            </details>}
          </div>
        </>}
      {error && <p role="alert">{error}</p>}
      {!operation && !adding && <footer><button type="button" onClick={close}>取消</button></footer>}
    </div>
  </Dialog>
}
