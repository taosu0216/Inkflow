import type { Manifest, Project, Snapshot } from '../domain'
import { batch, execute, type RecordStore, type StoredRow } from '../records'
import type { FeedbackEntry, FeedbackRound } from '../feedback'
import type { Vote } from '../votes'
import type { HistoryEntry, RoomComment } from './types'
import {encode} from '../http'
import {replayNative} from './native'

// A room that wakes from hibernation replays at most 31 updates. Old full snapshots remain valid.
const checkpointInterval=32
// A row holds about 2 MB at most, and one round can carry far more than that.
const partBytes=1_000_000
export type RoundHead = Omit<FeedbackRound, 'entries'>
const recentRounds=5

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
      -- A row here means the work is deleted and waits to be restored or cleared away.
      CREATE TABLE IF NOT EXISTS discarded (at INTEGER NOT NULL);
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
      CREATE TABLE IF NOT EXISTS assets (hash TEXT PRIMARY KEY, bytes INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS asset_tickets (ticket TEXT PRIMARY KEY, hash TEXT NOT NULL, inviteId TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback (target TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS votes (poll TEXT NOT NULL, who TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (poll, who));
      CREATE TABLE IF NOT EXISTS feedback_rounds (number INTEGER PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback_round_entries (number INTEGER NOT NULL, part INTEGER NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(number, part));
      CREATE TABLE IF NOT EXISTS feedback_told (target TEXT NOT NULL, number INTEGER NOT NULL, cleared INTEGER NOT NULL,
        PRIMARY KEY(target, number));
      CREATE TABLE IF NOT EXISTS revision_labels(revision INTEGER PRIMARY KEY, label TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (bucket TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(bucket, id));
      CREATE TABLE IF NOT EXISTS counters (channel TEXT PRIMARY KEY, version INTEGER NOT NULL);
    `)
  }

  /** Empties every table, the subscriptions of the room included. */
  destroy() {
    this.storage.transactionSync(() => {
      for (const { name } of this.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'").toArray()) {
        this.sql.exec('DELETE FROM "' + name + '"')
      }
    })
    this.latest = undefined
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

  discarded() {
    return this.sql.exec('SELECT 1 FROM discarded').toArray().length > 0
  }

  discard(value: boolean) {
    this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM discarded')
      if (value) this.sql.exec('INSERT INTO discarded VALUES (unixepoch())')
    })
  }

  move(projectId: string) {
    this.sql.exec('UPDATE room SET projectId = ?', projectId)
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
      publishedRevision: head.publishedRevision,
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

  /** All or none. False when they would pass the limit of a work. */
  keepAssets(files: { hash: string; bytes: number }[], limits: { files: number; total: number }) {
    const fresh = new Map(files.filter(file => this.assetBytes(file.hash) === undefined).map(file => [file.hash, file.bytes]))
    if (!fresh.size) return true
    const { count, total } = this.sql.exec<{ count: number; total: number }>('SELECT COUNT(*) AS count, COALESCE(SUM(bytes), 0) AS total FROM assets').one()
    if (count + fresh.size > limits.files || [...fresh.values()].reduce((sum, bytes) => sum + bytes, total) > limits.total) return false
    for (const [hash, bytes] of fresh) this.sql.exec('INSERT INTO assets VALUES (?, ?)', hash, bytes)
    return true
  }

  assetBytes(hash: string) {
    return this.sql.exec<{ bytes: number }>('SELECT bytes FROM assets WHERE hash = ?', hash).toArray().at(0)?.bytes
  }

  /** An hour of access to one file, for one invitation. A recent ticket is handed out again, so players keep one address. */
  ticket(hash: string, inviteId: string, code: string, now = Math.floor(Date.now() / 1000)) {
    this.sql.exec('DELETE FROM asset_tickets WHERE expires <= ?', now)
    const current = this.sql.exec<{ ticket: string }>('SELECT ticket FROM asset_tickets WHERE hash = ? AND inviteId = ? AND expires > ?', hash, inviteId, now + 1800)
      .toArray().at(0)
    if (current) return current.ticket
    this.sql.exec('INSERT INTO asset_tickets VALUES (?, ?, ?, ?)', code, hash, inviteId, now + 3600)
    return code
  }

  /** Withdrawing the invitation ends its tickets at once. */
  ticketed(ticket: string, hash: string, now = Math.floor(Date.now() / 1000)) {
    return this.sql.exec('SELECT 1 FROM asset_tickets t JOIN grants g ON g.inviteId = t.inviteId WHERE t.ticket = ? AND t.hash = ? AND t.expires > ?',
      ticket, hash, now).toArray().length > 0
  }

  votes(): Vote[] {
    return this.sql.exec<{ body: string }>('SELECT body FROM votes ORDER BY rowid').toArray().map(row => JSON.parse(row.body))
  }

  /** One vote for each person and poll. Voting again replaces it and keeps its place in the list. */
  vote(vote: Vote & { who: string }) {
    this.sql.exec('INSERT INTO votes VALUES (?, ?, ?) ON CONFLICT(poll, who) DO UPDATE SET body = excluded.body', vote.poll, vote.who, JSON.stringify(vote))
  }

  unvote(poll: string, who: string) {
    this.sql.exec('DELETE FROM votes WHERE poll = ? AND who = ?', poll, who)
  }

  entries(): FeedbackEntry[] {
    return this.sql.exec<{ body: string }>('SELECT body FROM feedback ORDER BY rowid').toArray().map(row => JSON.parse(row.body))
  }

  entry(target: string): FeedbackEntry | undefined {
    const row = this.sql.exec<{ body: string }>('SELECT body FROM feedback WHERE target = ?', target).toArray().at(0)
    return row && JSON.parse(row.body)
  }

  entryCount(kind?: string) {
    return this.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM feedback WHERE ?1 IS NULL OR json_extract(body, '$.kind') = ?1", kind ?? null).one().count
  }

  private roundHeads(where = '1', ...values: number[]): RoundHead[] {
    return this.sql.exec<{ body: string }>('SELECT body FROM feedback_rounds WHERE ' + where + ' ORDER BY number', ...values)
      .toArray().map(row => JSON.parse(row.body))
  }

  private full(head: RoundHead): FeedbackRound {
    const entries = this.sql.exec<{ body: string }>('SELECT body FROM feedback_round_entries WHERE number = ? ORDER BY part', head.number)
      .toArray().flatMap(row => JSON.parse(row.body))
    return { ...head, entries }
  }

  /** Without `all`: rounds still waiting for an agent, the last few, and the one a person can still withdraw. */
  rounds(all: boolean): FeedbackRound[] {
    return this.roundHeads(all ? '1' : `json_extract(body, '$.receivedAt') IS NULL AND json_extract(body, '$.withdrawnAt') IS NULL
      OR number > (SELECT MAX(number) FROM feedback_rounds) - ${recentRounds}
      OR number = (SELECT MAX(number) FROM feedback_rounds WHERE json_extract(body, '$.withdrawnAt') IS NULL)`)
      .map(head => this.full(head))
  }

  round(number: number) {
    const head = this.roundHeads('number = ?', number).at(0)
    return head && this.full(head)
  }

  /** The newest round that still counts. */
  lastRound(): RoundHead | undefined {
    return this.roundHeads("number = (SELECT MAX(number) FROM feedback_rounds WHERE json_extract(body, '$.withdrawnAt') IS NULL)").at(0)
  }

  /** The newest round that could have told an agent about the comments. */
  lastSpoken(): RoundHead | undefined {
    return this.roundHeads("number = (SELECT MAX(number) FROM feedback_rounds WHERE json_extract(body, '$.withdrawnAt') IS NULL AND json_extract(body, '$.edits') IS NULL)").at(0)
  }

  nextRound() {
    return this.sql.exec<{ number: number }>('SELECT COALESCE(MAX(number), 0) + 1 AS number FROM feedback_rounds').one().number
  }

  /** An agent reads every waiting round together. */
  receive(upTo: number, receivedAt: string, receivedBy: string) {
    this.storage.transactionSync(() => {
      const waiting = this.roundHeads("number <= ? AND json_extract(body, '$.receivedAt') IS NULL AND json_extract(body, '$.withdrawnAt') IS NULL", upTo)
      for (const head of waiting) this.writeRound({ ...head, receivedAt, receivedBy })
    })
  }

  finish(number: number, doneAt: string) {
    const head = this.roundHeads('number = ?', number).at(0)
    if (head && !head.doneAt) this.writeRound({ ...head, doneAt })
  }

  private writeRound({ entries, ...head }: RoundHead & { entries?: unknown }) {
    this.sql.exec('INSERT INTO feedback_rounds VALUES (?, ?) ON CONFLICT(number) DO UPDATE SET body = excluded.body', head.number, JSON.stringify(head))
  }

  /** Whether the newest round that still counts left the agent with a value, or with none. */
  told(target: string): 'value' | 'cleared' | undefined {
    const row = this.sql.exec<{ cleared: number }>('SELECT cleared FROM feedback_told WHERE target = ? ORDER BY number DESC LIMIT 1', target).toArray().at(0)
    return row && (row.cleared ? 'cleared' : 'value')
  }

  toldTargets() {
    return new Set(this.sql.exec<{ target: string }>('SELECT DISTINCT target FROM feedback_told').toArray().map(row => row.target))
  }

  decide(entry: FeedbackEntry) {
    // A cleared value stays until a round has told the agent about it.
    this.sql.exec('INSERT INTO feedback VALUES (?, ?) ON CONFLICT(target) DO UPDATE SET body = excluded.body', entry.target, JSON.stringify(entry))
  }

  forget(target: string) {
    this.sql.exec('DELETE FROM feedback WHERE target = ?', target)
  }

  submit(round: FeedbackRound) {
    this.storage.transactionSync(() => {
      this.writeRound(round)
      const encoder = new TextEncoder()
      let part: string[] = [], size = 0, index = 0
      const write = () => {
        if (part.length) this.sql.exec('INSERT INTO feedback_round_entries VALUES (?, ?, ?)', round.number, index++, '[' + part.join(',') + ']')
        part = []
        size = 0
      }
      for (const entry of round.entries) {
        const text = JSON.stringify(entry), bytes = encoder.encode(text).length + 1
        if (size + bytes > partBytes) write()
        part.push(text)
        size += bytes
        this.sql.exec('INSERT INTO feedback_told VALUES (?, ?, ?)', entry.target, round.number, entry.value === null ? 1 : 0)
        if (entry.value === null) this.forget(entry.target)
        else this.decide({ ...entry, round: round.number })
      }
      write()
    })
  }

  withdraw(round: FeedbackRound, withdrawnAt: string) {
    this.storage.transactionSync(() => {
      this.writeRound({ ...round, withdrawnAt })
      this.sql.exec('DELETE FROM feedback_told WHERE number = ?', round.number)
      for (const entry of round.entries) {
        const now = this.entry(entry.target)
        // A newer decision stands. Everything else becomes a draft again, except a page change taken off since.
        if (now ? now.round === round.number : entry.kind !== 'edit') this.decide(entry)
      }
    })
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
