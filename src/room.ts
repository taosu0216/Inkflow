import { DurableObject } from 'cloudflare:workers'
import { assetLimits } from './assets'
import type { Env } from './env'
import { manifest, parseProject, projectProblem, publish, save, validateProject, type Project } from './domain'
import { ContentError } from './errors'
import { CommandError } from './records'
import { conflict, forbidden as denied, gone, invalid, json, label as nameOf, missing, randomCode as newKey } from './http'
import { nativeState, nativeUpdate, replaceNative } from './room/native'
import { documentFormat, formatNeeded, nativeAssets, patchNative, publicProject } from './native'
import { noteMentions } from './mentions'
import { readable } from './mcp/readable'
import { RoomSockets } from './room/sockets'
import { RoomStore, type Grant, type Head } from './room/storage'
import { sessionKey, Subscriptions } from './room/subscriptions'
import type { RoomComment } from './room/types'
import { RoomFeedback } from './room/feedback'

type Body = Record<string, unknown>
const hash = (value: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))

function credential(request: Request) {
  const bearer = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{1,256})$/i)
  if (bearer) return bearer[1]
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return
  return request.headers.get('Sec-WebSocket-Protocol')?.split(/,\s*/)
    .find(protocol => protocol.startsWith('edit.'))?.slice(5)
}

function validAccess(value: unknown): value is Grant['access'] {
  return value === 'edit' || value === 'comment' || value === 'read'
}

function nameIn(request: Request, header: string) {
  const value = request.headers.get(header) || ''
  try {
    return nameOf(decodeURIComponent(value))
  } catch {
    return nameOf(value)
  }
}

function projectOf(body: unknown) {
  const project = parseProject(body)
  if (!project || validateProject(project).length) return null
  try {
    nativeState(project)
    return project
  } catch {
    return null
  }
}

function bundle(project: Project | null) {
  return project?.kind === 'bundle' ? JSON.parse(project.files['inkflow.bundle.json']) : null
}

export class ArtifactRoom extends DurableObject<Env> {
  private indexing=false
  // Every picture on a public page asks for the published work again.
  private shared?: { revision: number; project: Project }
  private shown?: { revision: number; names: Set<string> }
  private readonly store = new RoomStore(this.ctx.storage)
  private readonly sockets = new RoomSockets(this.ctx, this.store)
  private readonly subscriptions = new Subscriptions(this.ctx.storage.sql, this.sockets)
  private readonly feedback = new RoomFeedback(this.store, this.sockets)

  async fetch(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url)
    const { method, headers } = request
    const creating = method === 'POST' && pathname === '/api/rooms'
    const path = /^\/api\/(rooms|p)\/([\w-]+)(?:\/([a-z]+)(?:\/([\w-]+))?)?$/.exec(pathname)
    if (!path && !creating) return missing()

    let body: Body = {}
    if (request.body) {
      const input = await request.json().catch(() => null)
      if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid()
      body = input as Body
    }
    const [, group, id, route, child] = path ?? []
    const token = credential(request)
    const key = creating || (route === 'invite' && method === 'POST') ? 'room_' + newKey() : undefined
    const viewer = route === 'data' && typeof body.viewer === 'string' &&
      /^[\w-]{16,128}$/.test(body.viewer) ? body.viewer : undefined
    // All reads, conditions and writes below share one synchronous turn of this room.
    const remembered = route === 'feedback' ? headers.get('x-inkflow-device') : null
    const [digest, issued, visitor, session, device] = await Promise.all([
      token ? hash(token) : null, key ? hash(key) : null, viewer ? hash(viewer) : null,
      route === 'mcp' ? sessionKey(request, body) : null, remembered ? hash(remembered) : null,
    ])
    const head = this.store.head()
    const actor = nameIn(request, 'x-inkflow-actor'), agent = nameIn(request, 'x-inkflow-agent')
    if (creating) {
      const room = headers.get('x-inkflow-room')
      if (!room) return denied()
      if (head) return conflict()
      const draft = projectOf(body)
      if (!draft) return invalid(projectProblem(body))
      this.store.create(room, headers.get('x-inkflow-project') || room, issued!, draft, actor || '协作者')
      await this.index()
      return json({ id: room, key, revision: 1 }, 201)
    }
    if (!head || id !== head.id) return missing()
    const reader = group === 'p'
    const access = headers.get('x-inkflow-access')
    const grant = validAccess(access) ? { inviteId: 'owner', access } : digest && this.store.lookup(digest)
    const canEdit = grant?.access === 'edit'
    const canInvite = canEdit && grant?.inviteId === 'owner' &&
      (!validAccess(access) || headers.get('x-inkflow-invite') === '1')
    // The gateway has checked who may delete and restore. Both can be asked again.
    if (!reader && (route === 'delete' || route === 'undelete') && !child && method === 'POST' && headers.get('x-inkflow-internal') === '1') {
      const deleting = route === 'delete'
      this.store.discard(deleting)
      if (deleting) this.sockets.discard()
      else await this.index()
      return json({ deleted: deleting })
    }
    const discarded = this.store.discarded()
    if (!reader && route === 'meta' && !child && method === 'GET' && headers.get('x-inkflow-internal') === '1') {
      if (discarded) return gone()
      const { draft, published } = this.store.snapshot(head)
      return json({
        ...head, title: draft.title, kind: draft.kind, canEdit, canRead: Boolean(grant), access: grant?.access,
        manifest: published && manifest(published), draftManifest: manifest(draft),
        bundle: bundle(published), draftBundle: bundle(draft),
      })
    }
    if (!reader && route === 'disconnect' && !child && method === 'POST' && headers.get('x-inkflow-internal') === '1') {
      if (typeof body.userId !== 'string' || !body.userId) return invalid()
      this.sockets.disconnect(body.userId, typeof body.except === 'string' ? body.except : undefined)
      return json({ disconnected: true })
    }
    // The gateway has checked the person and the target project.
    if (!reader && route === 'move' && !child && method === 'POST' && headers.get('x-inkflow-internal') === '1') {
      if (discarded) return gone()
      if (typeof body.project !== 'string' || !body.project) return invalid()
      this.store.move(body.project)
      return json({ moved: true })
    }
    // The owner of the only account in this work's space deleted it. Nothing of the work stays.
    if (!reader && route === 'destroy' && !child && method === 'POST' && headers.get('x-inkflow-internal') === '1') {
      this.sockets.withdraw()
      this.sockets.closeAll()
      await this.ctx.storage.deleteAlarm()
      this.store.destroy()
      this.shared = this.shown = undefined
      return json({ destroyed: true })
    }
    // Only the gateway reaches this. Readers come through here too, and are limited to what is public.
    if (route === 'asset' && !child && method === 'POST' && headers.get('x-inkflow-internal') === '1') {
      if (discarded) return gone()
      // A member's role comes without an invitation, so there is nothing an address could be tied to.
      return this.assets(body, head, reader, grant || undefined, !validAccess(access))
    }
    if (!reader && !grant) return denied()
    // Only someone who could have seen the work learns what became of it.
    if (discarded && (!reader || head.publishedRevision)) {
      return headers.get('Upgrade')?.toLowerCase() === 'websocket' ? this.sockets.refuse(request) : gone()
    }
    if (child && route !== 'history' && route !== 'comments' && route !== 'invite' && route !== 'feedback') return missing()
    if (reader && !head.publishedRevision) return missing()
    if (reader && !route && method === 'GET') return json(this.publicCopy(head.publishedRevision!))

    if (route === 'data' || route === 'changes') {
      if (!reader && !canEdit) return denied()
      const channel = reader ? 'published' : 'preview'
      if (route === 'changes' && method === 'GET') {
        return this.sockets.connect(request, { channel, inviteId: grant?.inviteId })
      }
      if (route !== 'data' || method !== 'POST' || !visitor) return invalid()
      const project = this.store.project(reader ? head.publishedRevision : head.revision)!
      const identity = btoa(String.fromCharCode(...new Uint8Array(visitor)))
      try {
        const server=headers.get('x-inkflow-server')
        if(server&&server!==String(reader?head.publishedRevision:head.revision)) return conflict()
        const { rows, notify } = this.store.records(channel, manifest(project), identity, body.command,!!server)
        for(const name of notify) this.sockets.records(channel, name)
        return json(rows)
      } catch (error) {
        if (error instanceof CommandError) return json({ error: error.code }, error.status)
        throw error
      }
    }
    if (reader || !grant) return missing()
    if (route === 'mcp') return this.subscriptions.handle(request, body, grant, head, session)
    if (!route && method === 'GET') {
      const snapshot = this.store.snapshot(head)
      const behind = this.behind(headers, searchParams, snapshot.draft)
      if (behind) return behind
      if (agent) this.sockets.visit(agent, 'read')
      return json(searchParams.get('access') === '1'
        ? { ...snapshot, access: grant.access, canInvite }
        : snapshot)
    }
    if (route === 'live' && method === 'GET') {
      return this.sockets.connect(request, { channel: 'live', inviteId: grant.inviteId, name: actor })
    }
    if (route === 'comments') {
      if (agent) this.sockets.visit(agent, method === 'GET' ? 'read' : 'comment')
      if (method === 'GET' && !child) return json(this.store.comments())
      if (grant.access === 'read') return denied()
      const response = this.discuss(method, child, body, head, actor, agent)
      if (response.ok && method === 'POST') await this.index()
      return response
    }
    if (route === 'feedback') {
      const user = headers.get('x-inkflow-user')?.split(':')[0]
      const who = [user && 'user:' + user, device && 'device:' + btoa(String.fromCharCode(...new Uint8Array(device)))].filter(Boolean) as string[]
      // Someone with no account is known by a cookie, or by their link while they have none.
      const unknown = !who.length
      if (unknown) who.push('invite:' + grant.inviteId)
      const response = this.feedback.handle(method, child, body, head,
        { who, author: actor || '协作者', canDecide: grant.access !== 'read', canEdit, agent }, searchParams)
      if (unknown && method === 'GET') response.headers.append('Set-Cookie', 'ink_device=' + newKey() +
        '; HttpOnly; SameSite=Lax; Path=/api/rooms/; Max-Age=31536000' + (request.url.startsWith('https:') ? '; Secure' : ''))
      return response
    }
    if (!canEdit) return denied()
    if (route === 'composition' && method === 'PATCH') {
      if (!Number.isSafeInteger(body.revision)) return invalid()
      if (body.revision !== head.revision) return conflict(head.revision)
      const project = this.store.project(head.revision)!
      let patch
      try {
        patch = patchNative(project, body.changes)
      } catch (error) {
        if (error instanceof RangeError) return json({ error: 'limit_exceeded', message: error.message }, 413)
        return invalid(error instanceof ContentError ? error.message : undefined)
      }
      if (!patch.delta) return json({ revision: head.revision })
      const revision = head.revision + 1
      this.store.append(revision, patch.draft, actor || '协作者', null, patch.delta)
      this.sockets.nativeSaved(nativeUpdate(patch.delta), revision, undefined, agent)
      await this.index()
      return json({ revision })
    }
    if (route === 'collab' && method === 'GET') {
      // Pages from before this number existed send none.
      const format = searchParams.get('format')
      return this.sockets.connect(request, { channel: 'collab', inviteId: grant.inviteId, name: actor, format: Number(format) || 1, outdated: format ? 4005 : 4001 },
        this.store.project(head.revision)!)
    }
    if (route === 'invite') {
      if (!canInvite) return denied()
      if (method === 'GET' && !child) return json(this.store.invitations())
      if (method === 'POST' && !child) {
        const access = body.access ?? 'edit'
        if (!validAccess(access)) return invalid()
        const inviteId = crypto.randomUUID()
        this.store.issue({ inviteId, access }, issued!)
        return json({ id, inviteId, access, key }, 201)
      }
      if (method === 'DELETE' && child) {
        if (!this.store.revoke(child)) return missing()
        this.sockets.revoke(child)
        return json({ revoked: true })
      }
      return missing()
    }
    if(route==='history'&&method==='PATCH'&&child) {
      const version=Number(child)
      if(!/^[1-9]\d*$/.test(child)||version>head.revision)return missing()
      const label=body.label===''?'':nameOf(body.label)
      if(label===undefined||typeof body.expected!=='string')return invalid()
      if(!this.store.renameVersion(version,body.expected,label))return conflict()
      this.sockets.notify('history')
      return json({revision:version,label})
    }
    if (route === 'history' && method === 'GET') {
      if (!child) return json(this.store.history(head))
      const version = /^\d+$/.test(child) && this.store.project(Number(child))
      return version ? json(version) : missing()
    }
    if (method === 'POST' && route === 'unpublish') {
      if (body.revision !== head.revision) return conflict(head.revision)
      this.store.publish(null)
      this.sockets.withdraw()
      this.sockets.notify('publish')
      return json({ revision: head.revision })
    }
    if ((method === 'PUT' && !route) || (method === 'POST' && (route === 'publish' || route === 'restore'))) {
      const restored = route === 'restore' && typeof body.from === 'number' && this.store.project(body.from)
      const behind = restored && this.behind(headers, searchParams, restored)
      if (behind) return behind
      const response = this.update(head, route, body, actor || '协作者', agent)
      if (response.ok && route !== 'publish') await this.index()
      return response
    }
    return missing()
  }

  private publicCopy(revision: number) {
    if (this.shared?.revision !== revision) this.shared = { revision, project: publicProject(this.store.project(revision)!) }
    return this.shared.project
  }

  /** A file is readable when this work lists it and the caller reaches the work. Knowing its address is not enough. */
  private assets(body: Body, head: Head, reader: boolean, grant: Grant | undefined, invited: boolean) {
    if (body.op === 'keep') {
      if (reader || grant?.access !== 'edit') return denied()
      return this.store.keepAssets(body.files as { hash: string; bytes: number }[], assetLimits) ? json({ kept: true })
        : json({ error: 'limit_exceeded', message: '每件作品最多 300 个文件，合计 100 MiB。' }, 413)
    }
    const names = body.names as string[]
    let visible: Set<string> | undefined
    if (reader) {
      if (!head.publishedRevision) return missing()
      visible = this.publicFiles(head.publishedRevision)
    } else if (!grant && !(body.op === 'find' && typeof body.ticket === 'string' && names.length === 1 &&
      this.store.ticketed(body.ticket, names[0].slice(0, 64)))) return denied()
    const files = names.flatMap(name => {
      const bytes = !visible || visible.has(name) ? this.store.assetBytes(name.slice(0, 64)) : undefined
      return bytes === undefined ? [] : [{ name, bytes }]
    })
    if (body.op === 'find') return json({ files })
    if (reader || !files.length) return missing()
    return json({ ticket: invited ? this.store.ticket(names[0].slice(0, 64), grant!.inviteId, newKey()) : '' })
  }

  /** Every picture a reader loads asks this. The list is kept until the public version changes, not read from the whole document again. */
  private publicFiles(revision: number) {
    if (this.shown?.revision !== revision) this.shown = { revision, names: nativeAssets(this.store.project(revision)!) }
    return this.shown.names
  }

  private update(head: Head, route: string | undefined, body: Body, actor: string, agent?: string) {
    const { revision, from } = body
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision)) return invalid('请填写 revision，用上次读取或保存时返回的版本号。')
    const state = this.store.snapshot(head)
    if (route === 'publish') {
      const release = publish(state, revision)
      if (!release) return conflict(head.revision)
      this.store.publish(release.revision)
      this.sockets.notify('publish', undefined, undefined, agent)
      return json({ revision })
    }
    const restore = route === 'restore'
    if (restore && (typeof from !== 'number' || !Number.isSafeInteger(from))) return invalid()
    const selected = restore ? this.store.project(Number(from)) : projectOf(body.draft)
    if (!selected) return restore ? missing() : invalid(projectProblem(body.draft))
    const draft = replaceNative(selected, restore ? undefined : state.draft)
    if (!parseProject(draft)) return json({ error: 'limit_exceeded' }, 413)
    const next = save(state, revision, draft)
    if (!next) return conflict(head.revision)
    this.store.append(next.revision, draft, actor, restore ? Number(from) : null)
    if (restore || draft !== selected || draft.kind !== state.draft.kind) this.sockets.reload()
    this.sockets.notify(restore ? 'restore' : 'save', undefined, undefined, agent)
    return json(restore ? next : { revision: next.revision })
  }

  private discuss(method: string, id: string | undefined, body: Body, head: Head, actor?: string, agent?: string) {
    let comment: RoomComment
    if (method === 'POST' && !id) {
      const { text, parentId = null, anchor } = body
      if (typeof text !== 'string' || !text.trim() || text.trim().length > 2000 ||
          (anchor !== undefined && (typeof anchor !== 'string' || anchor.length > 500)) ||
          (body.author !== undefined && !nameOf(body.author))) return invalid('评论 1 至 2000 个字，anchor 最多 500 个字。')
      // A page picks the number, so a comment whose answer was lost can be sent again without becoming two.
      if (body.id !== undefined) {
        if (typeof body.id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(body.id)) return invalid('id 请填写小写的 UUID，或者不填。')
        const kept = this.store.comment(body.id)
        if (kept) return json(kept)
      }
      if (parentId !== null) {
        if (typeof parentId !== 'string') return invalid()
        const thread = this.store.comment(parentId)
        if (!thread) return missing()
        if (thread.parentId) return invalid('parentId 请填讨论的首条评论编号。')
        if (thread.resolved) return conflict()
      }
      const matches = text.matchAll(/(?:^|[^\w.+-])@([\p{L}\p{N}_-]{1,60})(?![\p{L}\p{N}_-])/gu)
      // A local tool may carry a person's own words with the agent's credential.
      const written = agent && body.person !== true
      comment = {
        id: (body.id as string | undefined) ?? crypto.randomUUID(), text: text.trim(), parentId, resolved: false, anchor,
        author: nameOf(body.author) || (written ? agent : actor) || '协作者', ...(written && { agent: true }), createdAt: new Date().toISOString(),
        mentions: [...new Set(Array.from(matches, match => match[1]))], revision: head.revision,
      }
    } else if (method === 'PATCH' && id) {
      const thread = this.store.comment(id)
      if (!thread) return missing()
      if (thread.parentId || typeof body.resolved !== 'boolean') return invalid()
      comment = { ...thread, resolved: body.resolved }
    } else return missing()
    this.store.writeComment(comment)
    this.sockets.notify('comment', comment, undefined, agent)
    return json(comment)
  }

  /** A tab opened before a kind of block existed deletes it for everyone once it loads it. A browser gets nothing to load. */
  private behind(headers: Headers, query: URLSearchParams, project: Project) {
    const format = Number(query.get('format')) || 1
    if (!headers.has('x-inkflow-browser') || format >= documentFormat) return
    const state = nativeState(project)
    if (state && formatNeeded(state.doc) > format) return json({ error: 'reload_required', message: '页面版本旧了。请刷新整个页面再继续，没同步的改动保存在这台设备上。' }, 400)
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    // What was still on its way when the work was deleted stays on the sender's device.
    if(this.store.discarded()) return
    if(!this.sockets.message(socket,message)||this.indexing||!this.env.DB) return
    const head=this.store.head()
    if(!head||head.id===head.projectId) return
    // Coalesce keystrokes. An alarm survives room hibernation, and never changes a publication.
    return this.index()
  }

  /** Requests that save update the listing themselves. The words follow a moment later, once for many edits. */
  private index() {
    if(this.indexing||!this.env.DB) return
    this.indexing=true
    return this.ctx.storage.setAlarm(Date.now()+1200).catch(error=>{
      this.indexing=false
      throw error
    })
  }

  async alarm() {
    this.indexing=false
    const head=this.store.head()
    if(!head||head.id===head.projectId||this.store.discarded()) return
    await this.env.DB.prepare('UPDATE artifacts SET revision=?, updated=? WHERE id=? AND revision<?')
      .bind(head.revision,head.updatedAt,head.id,head.revision).run()
    const draft=this.store.project(head.revision)!
    try {
      await noteMentions(this.env.DB,head.id,draft,this.store.comments(),()=>this.store.history(head)[0]?.actor??'协作者')
    } catch(error) {
      console.error('Mentions were not updated',(error as Error).message)
    }
    try {
      const body=readable(draft).markdown.slice(0,60_000)
      await this.env.DB.prepare('INSERT INTO work_text(id,body) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body').bind(head.id,body).run()
    } catch(error) {
      // Search is a convenience. A work this version cannot read must stay usable, and an alarm must not repeat for ever.
      console.error('Search text was not updated',(error as Error).message)
    }
  }

  webSocketClose(socket: WebSocket, code: number, reason: string) {
    if (code === 1000 || (code >= 3000 && code <= 4999)) socket.close(code, reason)
    else if (code !== 1006) socket.close()
    this.sockets.close(socket)
  }

  webSocketError(socket: WebSocket) {
    this.sockets.close(socket)
  }
}
