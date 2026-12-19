import type { Manifest, Project, Snapshot } from '../domain'
import { batch, execute, type RecordStore, type StoredRow } from '../records'
import type { HistoryEntry, RoomComment } from './types'
import {encode} from '../http'
import {replayNative} from './native'

// A room that wakes from hibernation replays at most 31 updates. Old full snapshots remain valid.
const checkpointInterval=32

export type Grant = { inviteId: string; access: 'edit' | 'comment' | 'read' }
export type Head = {
  id: string; projectId: string; revision: number; updatedAt: string; publishedRevision: number | null
}

export class RoomStore {
  private readonly sql: SqlStorage
  private latest?:{revision:number;draft:Project}

  constructor(private readonly storage: DurableObjectStorage) {
    this.sql = storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS room (
        id TEXT PRIMARY KEY, projectId TEXT NOT NULL, publishedRevision INTEGER
      );
      CREATE TABLE IF NOT EXISTS grants (
        inviteId TEXT PRIMARY KEY, digest BLOB NOT NULL UNIQUE, access TEXT NOT NULL, createdAt TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS revisions (
        revision INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, createdAt TEXT NOT NULL,
        actor TEXT NOT NULL, restoredFrom INTEGER, body TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS revision_labels(revision INTEGER PRIMARY KEY, label TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (bucket TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(bucket, id));
      CREATE TABLE IF NOT EXISTS counters (channel TEXT PRIMARY KEY, version INTEGER NOT NULL);
    `)
  }

  head() {
    return this.sql.exec<Head>(`SELECT id, projectId, revision, createdAt AS updatedAt, publishedRevision
      FROM revisions CROSS JOIN room ORDER BY revision DESC LIMIT 1`).toArray()[0] as Head | undefined
  }

  create(id: string, projectId: string, digest: ArrayBuffer, draft: Project, actor: string) {
    this.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO room(id, projectId) VALUES (?, ?)', id, projectId)
      this.issue({ inviteId: 'owner', access: 'edit' }, digest)
      this.append(1, draft, actor)
    })
  }

  issue(grant: Grant, digest: ArrayBuffer) {
    this.sql.exec('INSERT INTO grants VALUES (?, ?, ?, ?)',
      grant.inviteId, digest, grant.access, new Date().toISOString())
  }

  lookup(digest: ArrayBuffer) {
    return this.sql.exec<Grant>('SELECT inviteId, access FROM grants WHERE digest = ?', digest)
      .toArray().at(0)
  }

  invitations() {
    return this.sql.exec("SELECT inviteId, access, createdAt FROM grants WHERE inviteId <> 'owner' ORDER BY rowid").toArray()
  }

  revoke(inviteId: string) {
    return this.sql.exec("DELETE FROM grants WHERE inviteId = ? AND inviteId <> 'owner'", inviteId).rowsWritten
  }

  append(revision: number, draft: Project, actor: string, restoredFrom: number | null = null,delta?:Uint8Array) {
    const body=delta&&revision%checkpointInterval!==0?'Y1:'+encode(delta):JSON.stringify(draft)
    this.sql.exec('INSERT INTO revisions VALUES (?, ?, ?, ?, ?, ?, ?)',
      revision, draft.title, draft.kind, new Date().toISOString(), actor, restoredFrom, body)
    this.latest={revision,draft}
  }

  publish(revision: number | null) {
    this.sql.exec('UPDATE room SET publishedRevision = ?', revision)
  }

  history(head: Head): HistoryEntry[] {
    return this.sql.exec<Omit<HistoryEntry,'published'|'label'>&{label:string|null}>(`
      SELECT r.revision, r.title, r.kind, r.createdAt, r.actor, r.restoredFrom, l.label
      FROM revisions r LEFT JOIN revision_labels l ON l.revision=r.revision ORDER BY r.revision DESC
    `).toArray().map(({label,...entry})=>({...entry,published:entry.revision===head.publishedRevision,...(label?{label}:{})}))
  }

  renameVersion(revision:number,expected:string,label:string) {
    const current=this.sql.exec<{label:string}>('SELECT label FROM revision_labels WHERE revision=?',revision).toArray()[0]
    if((current?.label??'')!==expected)return false
    if(label)this.sql.exec('INSERT OR REPLACE INTO revision_labels VALUES (?,?)',revision,label)
    else this.sql.exec('DELETE FROM revision_labels WHERE revision=?',revision)
    return true
  }

  project(revision: number | null): Project | null {
    if (!revision) return null
    if(this.latest?.revision===revision)return this.latest.draft
    const changes:Uint8Array[]=[]
    const history=this.sql.exec<{revision:number;body:string}>(
      'SELECT revision,body FROM revisions WHERE revision<=? AND revision>? ORDER BY revision DESC',
      revision,revision-checkpointInterval)
    for(const row of history) {
      if(row.revision!==revision-changes.length) return null
      if(row.body.startsWith('Y1:')) {
        changes.push(Uint8Array.from(atob(row.body.slice(3)),c=>c.charCodeAt(0)))
        continue
      }
      const project=JSON.parse(row.body) as Project
      return changes.length?replayNative(project,changes.reverse()):project
    }
    return null
  }

  snapshot(head: Head): Snapshot {
    const draft = this.project(head.revision)!
    return {
      revision: head.revision,
      draft,
      published: head.publishedRevision === head.revision ? draft : this.project(head.publishedRevision),
    }
  }

  comments(): RoomComment[] {
    return this.sql.exec<{body: string}>('SELECT body FROM comments ORDER BY rowid')
      .toArray().map(row => JSON.parse(row.body))
  }

  comment(id: string): RoomComment | undefined {
    const row = this.sql.exec<{body: string}>('SELECT body FROM comments WHERE id = ?', id).toArray().at(0)
    return row && JSON.parse(row.body)
  }

  writeComment(comment: RoomComment) {
    this.sql.exec('INSERT INTO comments VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body',
      comment.id, JSON.stringify(comment))
  }

  records(channel: 'preview' | 'published', spec: Manifest, viewer: string, command: unknown, server=false) {
    const { sql } = this
    const prefix = channel + ':'
    const store:RecordStore = {
      rows(bucket): StoredRow[] {
        return sql.exec<{body: string}>('SELECT body FROM records WHERE bucket = ? ORDER BY rowid', prefix + bucket)
          .toArray().map(row => JSON.parse(row.body))
      },
      nextVersion() {
        return sql.exec<{version: number}>(`INSERT INTO counters VALUES (?, 1)
          ON CONFLICT(channel) DO UPDATE SET version = version + 1 RETURNING version`, channel).one().version
      },
      put(bucket, row) {
        sql.exec('INSERT INTO records VALUES (?, ?, ?) ON CONFLICT(bucket, id) DO UPDATE SET body = excluded.body',
          prefix + bucket, row.id, JSON.stringify(row))
      },
      remove(bucket, id) {
        sql.exec('DELETE FROM records WHERE bucket = ? AND id = ?', prefix + bucket, id)
      },
    }
    return this.storage.transactionSync(() => {
      if(command&&typeof command==='object'&&'op' in command&&command.op==='batch') {
        return batch(store,spec,viewer,'commands' in command?command.commands:null,server)
      }
      const result=execute(store,spec,viewer,command,server)
      return {rows:result.rows,notify:result.notify?[result.notify]:[]}
    })
  }
}
