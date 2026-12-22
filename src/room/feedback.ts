import { decisionProblem, outdatedCell, unfit, written } from '../decisions'
import { feedbackLimits, feedbackProblem, stands, type FeedbackEntry, type FeedbackKind, type FeedbackRound } from '../feedback'
import type { Project } from '../domain'
import { conflict, invalid, json, label as nameOf, missing } from '../http'
import { decisionBlocks, writtenAnswers } from '../native'
import { pollsIn, shownVotes, voteLimits, voteProblem } from '../votes'
import type { RoomSockets } from './sockets'
import type { Head, RoomStore } from './storage'

type Body = Record<string, unknown>
export type Decider = {
  /** Who is asking, as their connection shows it. The first is recorded on what they decide. Names are never used. */
  who: string[]
  author: string
  canDecide: boolean
  canEdit: boolean
  agent?: string
}

const refused = (message: string) => json({ error: 'forbidden', message }, 403)
const full = (message: string) => json({ error: 'limit_exceeded', message }, 413)

/** Anyone who may comment may decide. A decision never changes the document or what readers see. */
export class RoomFeedback {
  private parsed?: { revision: number; blocks: unknown[] }

  constructor(private readonly store: RoomStore, private readonly sockets: RoomSockets) {}

  handle(method: string, id: string | undefined, body: Body, head: Head, by: Decider, query: URLSearchParams) {
    if (method === 'GET') {
      if (by.agent) this.sockets.visit(by.agent, 'read')
      return id ? this.one(id, by) : this.list(query.get('rounds') === 'all', query.get('edits') === '1', head, by)
    }
    if (!by.canDecide) return json({ error: 'forbidden' }, 403)
    if (method === 'PUT' && !id) return body.kind === 'vote' ? this.vote(body, head, by) : this.put(body, head, by)
    if (method === 'POST' && !id) return this.submit(body, head, by)
    const round = this.store.round(Number(id))
    if (!round) return missing()
    if (round.withdrawnAt) return conflict()
    if (method === 'DELETE') return this.withdraw(round, by)
    if (method === 'PATCH') return body.done === true ? this.finish(round, by) : this.receive(round, by)
    return missing()
  }

  private shown({ who, ...entry }: FeedbackEntry, by: Decider) {
    return { ...entry, mine: !!who && by.who.includes(who) }
  }

  private round({ who, ...round }: FeedbackRound, by: Decider) {
    return { ...round, mine: !!who && by.who.includes(who), entries: round.entries.map(entry => this.shown(entry, by)) }
  }

  // Trials on a page are sent only to those who ask, so a page or a script from before them sees nothing new.
  private list(all: boolean, edits: boolean, head: Head, by: Decider) {
    const told = this.store.toldTargets()
    return json({
      entries: this.store.entries().filter(entry => edits || entry.kind !== 'edit').map(entry => ({ ...this.shown(entry, by), ...(told.has(entry.target) && { told: true }) })),
      rounds: this.store.rounds(all).map(round => this.round(round, by)),
      votes: shownVotes(this.blocks(head), this.store.votes(), by.who),
    })
  }

  private one(id: string, by: Decider) {
    const round = this.store.round(Number(id))
    return round ? json(this.round(round, by)) : missing()
  }

  private blocks(head: Head) {
    if (this.parsed?.revision !== head.revision) this.parsed = { revision: head.revision, blocks: decisionBlocks(this.store.project(head.revision)!) }
    return this.parsed.blocks
  }

  private done(result: unknown, by: Decider) {
    this.sockets.notify('feedback', undefined, undefined, by.agent)
    return json(result)
  }

  private vote(body: Body, head: Head, by: Decider) {
    if (by.agent) return refused('投票由人来投。')
    const { target, value } = body as { target: string; value: string[] | null }, problem = voteProblem(this.blocks(head), target, value)
    if (problem) return invalid(problem)
    const cast = this.store.votes().filter(vote => vote.poll === target), before = cast.find(vote => vote.who && by.who.includes(vote.who))
    if (!before && cast.length >= voteLimits.voters) return full('一个投票最多 ' + voteLimits.voters + ' 人。')
    // Signing in later gives the same person a second name to be known by. The vote stays the one it was.
    const who = before?.who ?? by.who[0]
    // Anonymous is decided as the vote is cast: by the poll, by what the voter's page showed, or by the vote it replaces.
    // Nothing about the person is stored beyond what is needed to change the vote later, so it can never be revealed.
    const anonymous = body.anonymous === true || !!before?.anonymous || !!pollsIn(this.blocks(head)).find(poll => poll.id === target)?.anonymous
    if (value === null) this.store.unvote(target, who)
    else this.store.vote({ poll: target, options: value, ...anonymous ? { name: '', at: '', anonymous } : { name: nameOf(body.author) || by.author, at: new Date().toISOString() }, who })
    return this.done({ target, value }, by)
  }

  private put(body: Body, head: Head, by: Decider) {
    const { target, kind, value, note } = body as { target: string; kind: FeedbackKind; value: unknown; note?: string }
    const problem = feedbackProblem(target, kind, value, note)
    if (problem) return invalid(problem)
    const prior = this.store.entry(target)
    if (kind === 'edit') {
      // Saving writes these into the source, so only someone who may edit can put one there.
      if (!by.canEdit) return refused('只有能编辑的人可以试改网页。')
      // A picture tried on the page has to be one of this work's own files.
      const picture = value as { p?: string; a?: string } | null
      if (picture?.p === 'src' && this.store.assetBytes(picture.a!.slice(6, 70)) === undefined) return invalid('这张图片不在这件作品里，请重新上传。')
      // Taken back or saved, a trial is simply gone. There is nothing to tell an assistant.
      if (value === null) {
        if (prior) this.store.forget(target)
        return this.done({ target, value: null }, by)
      }
    }
    // Clearing what is already recorded stays possible after its block has gone.
    if (value !== null || !prior) {
      const project: Project = this.store.project(head.revision)!
      const wrong = project.kind === 'document' ? decisionProblem(this.blocks(head), target, kind, value)
        : kind === 'values' || kind === 'edit' && ['html', 'react', 'bundle'].includes(project.kind) ? undefined : '这件作品只能记录网页参数（values）。'
      if (wrong) return invalid(wrong)
    }
    // Once an agent holds a value, taking it back has to be said too.
    if (value === null && prior?.round === undefined && this.store.told(target) !== 'value') {
      this.store.forget(target)
      return this.done({ target, value: null }, by)
    }
    const over = !prior && this.overLimit(kind, head)
    if (over) return over
    const was = kind === 'cell' && value !== null ? written(this.blocks(head), target) : undefined
    const entry: FeedbackEntry = { target, kind, value, ...(typeof note === 'string' && note.trim() && { note: note.trim() }),
      author: nameOf(body.author) || by.author, who: by.who[0], at: new Date().toISOString(), revision: head.revision,
      ...(was !== undefined && { was }), ...(kind === 'answer' && typeof body.text === 'string' && { text: body.text.slice(0, 200) }) }
    this.store.decide(entry)
    return this.done(this.shown(entry, by), by)
  }

  private overLimit(kind: FeedbackKind, head: Head) {
    if (kind === 'values' && this.store.entryCount('values') >= feedbackLimits.values) return full('网页参数最多记录 ' + feedbackLimits.values + ' 个名字。')
    if (kind === 'edit' && this.store.entryCount('edit') >= feedbackLimits.edits) return full('试改最多记录 ' + feedbackLimits.edits + ' 项。先保存或交给 AI 助手。')
    if (this.store.entryCount() < feedbackLimits.entries) return
    this.reclaim(head)
    if (this.store.entryCount() >= feedbackLimits.entries) return full('这件作品的反馈太多了。删掉不再需要的评审块，让助手读取后可以继续。')
  }

  /** Decisions about blocks that left the document, once no agent still waits for them. */
  private reclaim(head: Head) {
    const waiting = new Set(this.store.rounds(false).filter(round => !round.receivedAt && !round.withdrawnAt).map(round => round.number))
    const blocks = this.blocks(head)
    for (const entry of this.store.entries()) {
      if (entry.kind === 'values' || entry.kind === 'edit' || entry.round !== undefined && waiting.has(entry.round)) continue
      if (decisionProblem(blocks, entry.target, entry.kind, null)) this.store.forget(entry.target)
    }
  }

  private submit(body: Body, head: Head, by: Decider) {
    const note = typeof body.note === 'string' ? body.note.trim() : ''
    if (note.length > feedbackLimits.note) return invalid('说明最多 ' + feedbackLimits.note + ' 个字。')
    if (body.all === true && !by.canEdit) return refused('只有能编辑的人可以带上别人的选择。')
    // Trials go only when named, with the button beside them. The review button leaves them alone.
    const named = Array.isArray(body.edits) ? new Set(body.edits) : undefined
    if (named && !by.canEdit) return refused('只有能编辑的人可以把试改交给助手。')
    const entries = this.store.entries()
    const own = entries.filter(entry => (named ? entry.kind === 'edit' && named.has(entry.target) : entry.kind !== 'edit') &&
      entry.round === undefined && (body.all === true || !!entry.who && by.who.includes(entry.who)))
    const blocks = own.length ? this.blocks(head) : []
    // What the page no longer shows as chosen is not sent.
    const chosen = own.filter(entry => !unfit(blocks, entry) && !outdatedCell(entry, written(blocks, entry.target)))
    const waiting = this.current(chosen, head)
    // Handing over a page change says nothing about the comments, so it does not count as having told them.
    const last = this.store.lastSpoken()
    const talked = !named && this.store.comments().some(comment => !comment.agent && comment.createdAt > (last?.at ?? ''))
    if (!waiting.length && !note && !talked) return invalid('你还没有新的选择或评论，不用提交。')
    const round: FeedbackRound = { number: this.store.nextRound(), author: nameOf(body.author) || by.author, who: by.who[0],
      at: new Date().toISOString(), revision: head.revision, ...(note && { note }), ...(named && { edits: true }), entries: waiting }
    this.store.submit(round)
    return this.done(this.round(round, by), by)
  }

  private withdraw(round: FeedbackRound, by: Decider) {
    if (!by.canEdit && !(round.who && by.who.includes(round.who))) return refused('只能撤回自己提交的那一轮。')
    if (round.receivedAt || round.number !== this.store.lastRound()?.number) return conflict()
    const at = new Date().toISOString()
    this.store.withdraw(round, at)
    return this.done(this.round({ ...round, withdrawnAt: at }, by), by)
  }

  private receive(round: FeedbackRound, by: Decider) {
    if (!by.canEdit) return json({ error: 'forbidden' }, 403)
    if (round.receivedAt) return json(this.round(round, by))
    this.store.receive(round.number, new Date().toISOString(), by.agent || by.author)
    return this.done(this.round(this.store.round(round.number)!, by), by)
  }

  /** The assistant has written a round's trials into the code, so they come off the page. One changed since stays. */
  private finish(round: FeedbackRound, by: Decider) {
    if (!by.canEdit) return json({ error: 'forbidden' }, 403)
    const at = new Date().toISOString()
    if (!round.receivedAt) this.store.receive(round.number, at, by.agent || by.author)
    for (const entry of this.store.entries()) if (entry.kind === 'edit' && entry.round === round.number) this.store.forget(entry.target)
    this.store.finish(round.number, at)
    return this.done(this.round(this.store.round(round.number)!, by), by)
  }

  /** Undo or a later edit may have replaced a chosen answer in the text. The agent hears what holds now. */
  private current(waiting: FeedbackEntry[], head: Head) {
    if (!waiting.some(entry => entry.kind === 'answer')) return waiting
    const answers = writtenAnswers(this.store.project(head.revision)!)
    return waiting.flatMap(entry => {
      const now = entry.kind === 'answer' ? answers.get(entry.target) : undefined
      if (now === undefined || stands(entry, now)) return [entry]
      // Picked and taken back before anyone heard of it.
      if (now === null && !this.store.told(entry.target)) {
        this.store.forget(entry.target)
        return []
      }
      return [{ ...entry, value: now, text: now }]
    })
  }
}
