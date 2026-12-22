import { useEffect, useState } from 'react'
import type { Room } from '../../sdk/client'
import Copy from 'kubai-icons-react/line/icons/copy'
import Check from 'kubai-icons-react/line/icons/check'
import Arrow from 'kubai-icons-react/line/icons/arrow-up-right'
import Save from 'kubai-icons-react/line/icons/save'
import UserPlus from 'kubai-icons-react/line/icons/user-plus'
import Globe from 'kubai-icons-react/icons/globe'
import { manifest, type Project } from '../../src/domain'
import { client, messageFor, type StudioProps } from '../session'
import { AgentMark, tint } from '../native/mark'
import { doingWords, useSeats } from '../native/seats'

export function SavePrompt({ session, children }: { session: StudioProps; children: string }) {
  return <div className="if-stack">
    <p>{children}</p>
    <button className="if-primary" disabled={session.busy || session.conflict || session.pending} onClick={() => void session.save()}>
      <Save trigger="auto" size={17} />{session.busy ? '保存中…' : '保存到我的空间'}
    </button>
  </div>
}

function LinkBox({ url, invite = false }: { url: string; invite?: boolean }) {
  const [feedback, report] = useState('')
  return <div className="if-stack">
    <input className="if-input" aria-label={invite ? '编辑链接' : '公开链接'} value={url} readOnly onFocus={e => e.target.select()} />
    <div className="if-actions">
      <button className="if-primary" onClick={async () => {
        try {
          await navigator.clipboard.writeText(url)
          report('链接已复制')
        } catch {
          report('请选择上方链接，手动复制。')
        }
      }}>
        {feedback === '链接已复制' ? <Check trigger="auto" size={17} /> : <Copy trigger="auto" size={17} />}
        {invite ? '复制邀请链接' : '复制公开链接'}
      </button>
      {!invite && <a className="if-secondary" href={url} target="_blank" rel="noopener noreferrer">
        打开作品<Arrow trigger="auto" size={17} />
      </a>}
    </div>
    {feedback && <p role="status">{feedback}</p>}
  </div>
}

export function Identity({ session }: { session: StudioProps }) {
  const [value, setValue] = useState(session.author)
  return <form className="if-actions" onSubmit={e => { e.preventDefault(); session.setAuthor(value); setValue(value.trim()) }}>
    <input className="if-input" value={value} maxLength={60} aria-label="我的昵称" placeholder="我的昵称"
      onFocus={e => e.target.select()} onChange={e => setValue(e.target.value)} />
    <button className="if-secondary" type="submit" disabled={!value.trim() || value.trim() === session.author}>更新昵称</button>
  </form>
}

type Member = Awaited<ReturnType<typeof client.people>>['people'][number]
const ranks = { owner: '所有者', edit: '可编辑', comment: '可评论', read: '仅查看' }

/** Everyone who can open this work, one row each: the space's members, visitors by link, and assistants at work. */
function Roster({ session, room }: { session: StudioProps; room: Room }) {
  const [members, show] = useState<Member[]>([])
  const seats = useSeats()
  useEffect(() => {
    let current = true
    client.people(room).then(({ people }) => { if (current) show(people) }, () => { /* The names of those present still show. */ })
    return () => { current = false }
  }, [room, session.access])
  // Documents and boards know what each person is doing. Other works only know the names.
  const here = new Map<string, { agent: boolean; doing?: string; color?: string }>(session.names.map(name => [name, { agent: false }]))
  for (const seat of seats) here.set(seat.name, { agent: seat.agent, doing: seat.doing && doingWords[seat.doing], color: seat.color })
  const known = new Set(members.map(member => member.name)), others = [...here].filter(([name]) => !known.has(name) && name !== session.author)
  const mine = members.some(member => member.name === session.author)
  const row = (key: string, name: string, role: string, agent = false) => {
    const now = name === session.author ? { agent: false, doing: '你' } : here.get(name)
    return <li key={key}>
      <b data-agent={agent || undefined} style={agent ? undefined : { background: tint(name) }}>{agent ? <AgentMark name={name} /> : Array.from(name)[0]}{now && <i />}</b>
      <span>{name}<small>{now ? now.doing ?? '在线' : '不在线'}</small></span><em>{role}</em>
    </li>
  }
  return <ul className="if-roster" aria-label="能打开这件作品的人">
    {!mine && row('me', session.author, roles[session.access])}
    {members.map(member => row(member.id, member.name, ranks[member.role]))}
    {others.map(([name, { agent }]) => row(name, name, agent ? 'AI 助手' : '通过链接', agent))}
  </ul>
}

export function Members({ session, manage }: { session: StudioProps; manage: () => void }) {
  const { room, access, canInvite } = session
  const sharedEdit = !canInvite && access === 'edit' && room?.key.startsWith('room_') &&
    new URLSearchParams(location.hash.slice(1)).get('edit') === room.key
  return <div className="if-stack">
    {room && <Roster session={session} room={room} />}
    <div className="if-stack if-divider">
      <h3>{canInvite ? '用链接邀请' : '当前权限 · ' + roles[access]}</h3>
      {!room ? <SavePrompt session={session}>保存一份自己的作品，邀请朋友或助手一起编辑。</SavePrompt>
        : canInvite ? <Invites room={room} /> : sharedEdit ? <>
          <p>这是你收到的编辑邀请。持有它的人能修改同一份草稿、发布作品。请只发给共同创作者。</p>
          <LinkBox url={client.inviteUrl(room)} invite />
        </> : <p>如需其他权限，请向作品所有者索取新的邀请链接。</p>}
    </div>
    {canInvite && <div className="if-stack if-divider">
      <h3>加入整个空间</h3><p>空间成员能打开这个空间的全部作品。</p>
      <button className="if-secondary" onClick={manage}>管理空间成员</button>
    </div>}
    <div className="if-stack if-divider"><h3>我的昵称</h3><Identity session={session} /></div>
  </div>
}

type Grant = Awaited<ReturnType<typeof client.invites>>[number]
const roles = { edit: '可编辑', comment: '可评论', read: '仅查看' }

function Invites({ room }: { room: Room }) {
  const [grants, update] = useState<Grant[]>([])
  const [access, setAccess] = useState<Grant['access']>('edit')
  const [current, setCurrent] = useState<Awaited<ReturnType<typeof client.grant>>>()
  const [selected, select] = useState('')
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [tick, refresh] = useState(0)
  useEffect(() => {
    let mounted = true
    client.invites(room)
      .then(data => { if (mounted) update(data.reverse()) })
      .catch(error => { if (mounted) report(messageFor(error)) })
    return () => { mounted = false }
  }, [room, tick])

  async function modify(revoke?: string) {
    wait(true)
    report('')
    try {
      if (revoke) {
        await client.revoke(room, revoke)
        if (current?.inviteId === revoke) setCurrent(undefined)
        select('')
      } else {
        setCurrent(await client.grant(room, access))
      }
      refresh(n => n + 1)
    } catch (error) {
      report(messageFor(error))
    } finally {
      wait(false)
    }
  }
  return <>
    <div className="if-tabs">
      {(['edit', 'comment', 'read'] as const).map(role => <button key={role}
        disabled={busy} aria-pressed={access === role} onClick={() => setAccess(role)}>{roles[role]}</button>)}
    </div>
    <p>{access === 'edit' ? '拿到链接的人能一起修改同一份草稿、发布作品。请只发给共同创作者。'
      : access === 'comment' ? '拿到链接的人能看草稿，参与和解决讨论。' : '拿到链接的人能看草稿和评论。'}</p>
    {current?.access === access ?
      <LinkBox key={current.inviteId} url={client.inviteUrl(current)} invite />
      : <button className="if-primary" disabled={busy} onClick={() => void modify()}>
        <UserPlus trigger="auto" size={17} />生成邀请链接
      </button>}
    {error && <p role="alert">{error}</p>}
    {!!grants.length && <div>
      <h3>已发出的邀请</h3>
      {grants.map(grant => <div className="if-inline if-grant" key={grant.inviteId}>
        <strong>{roles[grant.access]}</strong>
        <small>{new Date(grant.createdAt).toLocaleString('zh-CN')}</small>
        {selected === grant.inviteId ? <>
          <button className="if-quiet" disabled={busy} onClick={() => select('')}>取消</button>
          <button className="if-quiet if-danger" disabled={busy} onClick={() => void modify(grant.inviteId)}>确认撤销</button>
        </> : <button className="if-quiet" onClick={() => select(grant.inviteId)}>撤销</button>}
      </div>)}
    </div>}
  </>
}

export function Share({ session, publish, members }: { session: StudioProps; publish: () => void; members: () => void }) {
  const [confirm, setConfirm] = useState(false)
  const native = session.draft.kind === 'document' || session.draft.kind === 'board'
  return <div className="if-stack">
    {native && session.canInvite && <div className="if-stack if-note">
      <h3>一起编辑</h3>
      <p>给同伴发可编辑的邀请。你们会看到彼此的修改。</p>
      <button className="if-primary" onClick={members}><UserPlus trigger="auto" size={17} />邀请成员一起编辑</button>
    </div>}
    {native && <h3>公开阅读</h3>}
    {session.publishedUrl ? <>
      <p>{native ? '公开链接供读者查看。读者不能改原稿。' : '获得公开链接的人可以使用已发布的作品。'}草稿改动需要重新发布才会公开。</p>
      <LinkBox url={session.publishedUrl} />
      {session.access === 'edit' && (confirm ? <div className="if-stack if-note">
        <p>撤下后，原公开链接将无法打开作品。草稿和版本记录保留。</p>
        <div className="if-actions">
          <button className="if-secondary" onClick={() => setConfirm(false)}>取消</button>
          <button className="if-secondary if-danger" disabled={session.busy || session.pending || session.conflict}
            onClick={async () => { if (await session.unpublish()) setConfirm(false) }}>确认撤下</button>
        </div>
      </div> : <button className="if-quiet if-danger" onClick={() => setConfirm(true)}>撤下公开作品</button>)}
    </> : session.access !== 'edit' ? <p>作品还未公开。</p> : <>
      <p>作品还未公开。发布后，读者可以打开链接使用作品。</p>
      <button className="if-primary" onClick={publish}>发布作品<Arrow trigger="auto" size={17} /></button>
    </>}
    {!native && session.canInvite && <button className="if-secondary" onClick={members}><UserPlus trigger="auto" size={17} />邀请成员一起编辑</button>}
  </div>
}

const access = {
  private: '访客只能查看和修改自己在当前浏览器创建的记录。',
  public: '所有访客都能查看记录。每人只能修改自己在当前浏览器创建的记录。',
  shared: '所有访客都能查看、修改和删除任何人的记录。',
  server: '只有服务端代码可以读写。访客能看到哪些数据、能做哪些操作，由代码决定。',
}

function DataAccess({ project }: { project: Project }) {
  const { collections, connections, serverConnections=[] } = manifest(project)
  return <>
    {(['private', 'public', 'shared', 'server'] as const).map(scope => {
      const names = Object.keys(collections).filter(key => collections[key] === scope)
      return names.length > 0 && <div className="if-note" key={scope}>
        <strong>数据记录 · {names.join('、')}</strong>
        <p>{access[scope]}</p>
      </div>
    })}
    {!!connections.length && <div className="if-note">网页请求的外部操作 · {connections.join('、')}</div>}
    {!!serverConnections.length && <div className="if-note">仅服务端可请求的外部操作 · {serverConnections.join('、')}</div>}
    {(connections.length+serverConnections.length)>0&&<p>发布不会新增授权。请在连接器中核对允许访客使用的账户和写入操作。</p>}
  </>
}

export function Publish({ session, done }: { session: StudioProps; done: () => void }) {
  const published = !!session.publishedUrl
  const [reviewed] = useState(session.draft)
  const changed = reviewed !== session.draft
  return <div className="if-stack">
    <h3><Globe color="currentColor" size={22} trigger="auto" />{session.draft.title}</h3>
    <p>{published ? '这次发布会更新原来的公开链接。' : '发布后，任何拿到链接的人都能使用作品。'}
      {(session.draft.kind === 'document' || session.draft.kind === 'board') && '公开链接不能修改原稿。想一起编辑，请使用「邀请协作」。'}
      {session.draft.kind === 'bundle' ? '读者可以下载前端文件。' : '发布会保存草稿，公开全部作品文件。'}
      请移除密钥和私人信息。</p>
    <DataAccess project={session.draft} />
    {session.pending && <p role="status">有更改尚未同步，请等待保存完成。</p>}
    {changed && <p role="alert">草稿已更新。请关闭面板，检查内容后再发布。</p>}
    <button className="if-primary" disabled={session.busy || session.pending || session.conflict || changed}
      onClick={async () => { if (await session.publish()) done() }}>
      {session.busy ? '发布中…' : '确认发布'}<Arrow trigger="auto" size={17} />
    </button>
  </div>
}
