import { Fragment as Group, useContext, useEffect, useRef, useState, type MouseEvent } from 'react'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type ReactNodeViewProps } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import { Fragment, type Node as Block } from '@tiptap/pm/model'
import { Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { Check, Ellipsis, ImagePlus, Plus } from 'lucide-react'
import { voteLimits } from '../../../src/votes'
import { ReviewContext } from '../../review'
import { tint } from '../mark'
import { Poll, PollOption, PollTitle } from '../model'
import { action } from './action'
import { DocumentContext } from './blocks'
import { around, insertBlockNode, leave as leaveBlock, step, takesFiles } from './decide/edit'
import { Menu } from './decide/Menu'

const name = () => crypto.randomUUID().slice(0, 8)

/** An empty poll, with the caret at the question. */
export const insertPoll = insertBlockNode(({ nodes: { poll, pollTitle, pollOption, paragraph } }) =>
  poll.create({ id: name() }, [pollTitle.create(), ...[0, 1].map(() => pollOption.create({ id: name() }, paragraph.create()))]))

/** The option the caret is in, with its place in the document. */
export function optionAt(state: EditorState) {
  const { $from } = state.selection
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type.name === 'pollOption') {
    const poll = $from.node(depth - 1)
    return { option: $from.node(depth), at: $from.before(depth), index: $from.index(depth - 1) - 1, poll, pollAt: $from.before(depth - 1), first: $from.depth === depth + 1 && $from.index(depth) === 0 }
  }
}
const empty = (option: Block) => option.childCount === 1 && !option.firstChild!.content.size
const unused = (poll: Block) => !poll.firstChild!.content.size && poll.childCount === 2 && empty(poll.child(1))

/** Options come and go by splitting, pasting and copying. Each needs one name of its own for the votes to follow. */
function names(transactions: readonly Transaction[], _: EditorState, state: EditorState) {
  // A change from someone else was already named on their side.
  if (!transactions.some(tr => tr.docChanged && !tr.getMeta(ySyncPluginKey)?.isChangeOrigin)) return null
  const tr = state.tr
  state.doc.descendants((node, at) => {
    if (node.type.name !== 'poll') return !node.isTextblock
    // A copied poll is renamed with the other blocks, which know the copy from the original.
    const seen = new Set<string>()
    node.forEach((option, offset) => {
      if (option.type.name !== 'pollOption') return
      if (!option.attrs.id || seen.has(option.attrs.id)) tr.setNodeAttribute(at + 1 + offset, 'id', name())
      else seen.add(option.attrs.id)
    })
    return false
  })
  return tr.docChanged ? tr : null
}

const removePoll = (editor: Editor, at: number, node: Block) => editor.commands.command(({ tr, state }) => {
  tr.replaceWith(at, at + node.nodeSize, state.schema.nodes.paragraph.create())
  tr.setSelection(TextSelection.create(tr.doc, at + 1))
  return true
})

/** Several copied lines are several options. The editor asks this before it reads the text as anything else. */
export function pasteOptions(editor: Editor, text: string) {
  const { state, view } = editor, here = optionAt(state)
  const lines = text.split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•]|\d+[.)、])\s*/, '').replace(/\t+/g, ' ').trim()).filter(Boolean)
  if (lines.length < 2 || !here?.first) return false
  const { pollOption, paragraph } = state.schema.nodes, blank = empty(here.option)
  const room = voteLimits.options - (here.poll.childCount - 1) + (blank ? 1 : 0)
  if (room < 1) return true
  const added = lines.slice(0, room).map(line => pollOption.create({ id: name() }, paragraph.create(null, state.schema.text(line))))
  const after = here.at + here.option.nodeSize, from = blank ? here.at : after, tr = state.tr.replaceWith(from, after, added)
  action(editor, () => view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(from + Fragment.from(added).size - 1), -1)).scrollIntoView()))
  return true
}

const RichPoll = Poll.extend({
  addNodeView: () => ReactNodeViewRenderer(PollView),
  addProseMirrorPlugins() {
    return [new Plugin({ appendTransaction: names })]
  },
  addKeyboardShortcuts() {
    const { editor } = this
    const leave = () => editor.commands.command(({ tr, state }) => {
      const here = optionAt(state)
      if (!here) return false
      const cut = here.index > 1 && empty(here.option), end = here.pollAt + here.poll.nodeSize
      if (cut) tr.delete(here.at, here.at + here.option.nodeSize)
      const after = tr.mapping.map(end)
      const next = tr.doc.resolve(after).nodeAfter
      if (!(next?.type.name === 'paragraph' && !next.content.size)) tr.insert(after, state.schema.nodes.paragraph.create())
      tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView()
      return true
    })
    return {
      Enter: () => {
        const { state } = editor, { $from } = state.selection
        if ($from.parent.type.name === 'pollTitle') return editor.commands.setTextSelection($from.after() + 2)
        const here = optionAt(state)
        if (!here) return false
        if (empty(here.option)) return here.index === here.poll.childCount - 2 && here.index > 1 ? leave() : true
        // At the end of a line, an empty option below is the next one to fill.
        const next = here.index + 2 < here.poll.childCount ? here.poll.child(here.index + 2) : undefined
        if (next && empty(next) && state.selection.empty && here.first && $from.parentOffset === $from.parent.content.size) return editor.commands.setTextSelection(here.at + here.option.nodeSize + 2)
        if (here.poll.childCount - 1 >= voteLimits.options) return true
        // At the end of its words the next option starts empty. A split would hand it this option's picture.
        if (state.selection.empty && here.first && $from.parentOffset === $from.parent.content.size) return editor.commands.command(({ tr }) => {
          const { pollOption, paragraph } = state.schema.nodes, after = here.at + here.option.nodeSize
          tr.insert(after, pollOption.create({ id: name() }, paragraph.create()))
          tr.setSelection(TextSelection.create(tr.doc, after + 2)).scrollIntoView()
          return true
        })
        return editor.commands.splitListItem('pollOption')
      },
      'Mod-Enter': () => leave(),
      // Esc goes back to the words below, without adding or removing anything in the poll.
      Escape: () => { const block = around(editor.state, 'poll'); return !!block && leaveBlock(editor, block.at) },
      Tab: () => { const block = around(editor.state, 'poll'); return !!block && (step(editor, block.node, block.at, 1) || leaveBlock(editor, block.at)) },
      'Shift-Tab': () => { const block = around(editor.state, 'poll'); if (!block) return false; step(editor, block.node, block.at, -1); return true },
      Backspace: () => {
        const { state } = editor, { $from, empty: caret } = state.selection
        if (!caret || $from.parentOffset) return false
        if ($from.parent.type.name === 'pollTitle') {
          const poll = $from.node(-1)
          return poll.textContent || poll.childCount > 3 ? true : removePoll(editor, $from.before(-1), poll)
        }
        const here = optionAt(state)
        if (!here?.first) return false
        if (!empty(here.option)) return true
        if (here.poll.childCount === 2) return unused(here.poll) ? removePoll(editor, here.pollAt, here.poll) : editor.commands.setTextSelection(here.at - 1)
        return editor.commands.command(({ tr }) => {
          tr.delete(here.at, here.at + here.option.nodeSize)
          tr.setSelection(TextSelection.near(tr.doc.resolve(here.at), -1))
          return true
        })
      },
    }
  },
})

function PollView({ node, editor, getPos, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext), review = useContext(ReviewContext)
  const { id, multiple, closed, anonymous } = node.attrs, votes = review.votes(id) ?? []
  const add = () => action(editor, () => editor.chain().focus().command(({ tr, state }) => {
    const { pollOption, paragraph } = state.schema.nodes, end = getPos()! + node.nodeSize - 1
    tr.insert(end, pollOption.create({ id: name() }, paragraph.create()))
    tr.setSelection(TextSelection.create(tr.doc, end + 2))
    return true
  }).run())
  // Two people can each remove one of the last two options. An empty line takes their place.
  const bare = node.childCount === 1
  useEffect(() => { if (bare && editing) add() }, [bare, editing])
  // What the room tells about the votes depends on this setting, so ask again once it has the change.
  const before = useRef(anonymous)
  useEffect(() => {
    if (before.current === anonymous) return
    before.current = anonymous
    const timer = setTimeout(review.refresh, 800)
    return () => clearTimeout(timer)
  }, [anonymous])
  const change = (attrs: object) => () => action(editor, () => updateAttributes(attrs))
  const count = closed ? '投票已结束' + (votes.length ? '，' + votes.length + ' 人投票' : '') : votes.length ? votes.length + ' 人已投' : multiple ? '可以选多项' : ''
  return <NodeViewWrapper as="section" className="ink-poll" data-multiple={multiple || undefined} data-closed={closed || undefined} data-anonymous={anonymous || undefined}
    data-votable={!editing && review.canDecide && !closed || undefined}>
    <NodeViewContent className="ink-poll-body" />
    <footer contentEditable={false}>
      <span>{[anonymous ? '匿名投票' : '', count].filter(Boolean).join(' · ')}</span>
      {editing && <>
        {!closed && node.childCount - 1 < voteLimits.options && <button type="button" onClick={add}><Plus size={14} />选项</button>}
        <Menu label="投票设置" items={[
          ...closed ? [] : [{ title: multiple ? '改为单选' : '改为多选', run: change({ multiple: !multiple }) }],
          { title: anonymous ? '改为实名' : '改为匿名', run: change({ anonymous: !anonymous }) },
          { title: closed ? '重新开始' : '结束投票', run: change({ closed: !closed }) },
          { title: '删除投票', run: () => action(editor, deleteNode) },
        ]}><Ellipsis size={15} /></Menu>
      </>}
    </footer>
  </NodeViewWrapper>
}

const RichOption = PollOption.extend({ addNodeView: () => ReactNodeViewRenderer(OptionView) })

const faces = 5
/** The faces of those who chose this, with their names one hover, focus or press away. */
function Voters({ names, option }: { names: (string | undefined)[]; option: string }) {
  const [listed, list] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!listed) return
    const outside = (event: Event) => { if (!root.current?.contains(event.target as globalThis.Node)) list(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [listed])
  const known = names.filter(name => name !== undefined), unnamed = names.length - known.length
  const face = (name?: string) => name === undefined ? <b aria-hidden="true" className="is-unnamed">匿</b> : <b aria-hidden="true" style={{ background: tint(name) }}>{Array.from(name)[0]}</b>
  return <span ref={root} className="ink-voters" data-listed={listed || undefined}>
    <button type="button" aria-expanded={listed} aria-label={'投给' + option + '的人：' + [...known, ...unnamed ? [unnamed + ' 人匿名'] : []].join('、')}
      onMouseDown={event => event.preventDefault()} onClick={() => list(!listed)} onBlur={() => list(false)}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); list(false); event.currentTarget.blur() } }}>
      {names.slice(0, faces).map((name, index) => <Group key={index}>{face(name)}</Group>)}
      {names.length > faces && <i>+{names.length - faces}</i>}
    </button>
    <span className="ink-voter-card" aria-hidden="true">
      {known.map((name, index) => <span key={index}>{face(name)}{name}</span>)}
      {unnamed > 0 && <span>{face()}匿名{unnamed > 1 ? ' ' + unnamed + ' 人' : ''}</span>}
    </span>
  </span>
}

function OptionView({ node, editor, getPos }: ReactNodeViewProps) {
  const { editing, place } = useContext(DocumentContext), review = useContext(ReviewContext)
  const picker = useRef<HTMLInputElement>(null)
  const parent = () => { const at = getPos(); return at === undefined ? undefined : editor.state.doc.resolve(at).parent }
  // The settings are on the poll, which does not redraw its options when only they change.
  useEditorState({ editor, selector: () => { const poll = parent(); return poll && [poll.attrs.id, poll.attrs.multiple, poll.attrs.closed, poll.attrs.anonymous].join() } })
  const poll = parent()
  const id = String(node.attrs.id), votes = poll ? review.votes(poll.attrs.id) : undefined
  const chosen = votes?.filter(vote => vote.options.includes(id)) ?? [], mine = votes?.find(vote => vote.mine), on = !!mine?.options.includes(id)
  const label = node.firstChild!.textContent || '这一项', open = review.canDecide && !poll?.attrs.closed
  function cast() {
    const now = parent()!
    if (!review.canDecide || now.attrs.closed) return
    // An option that has since been removed no longer counts.
    const known = new Set(Array.from({ length: now.childCount - 1 }, (_, index) => String(now.child(index + 1).attrs.id)))
    const kept = (mine?.options ?? []).filter(option => option !== id && known.has(option))
    const next = on ? kept : now.attrs.multiple ? [...kept, id] : [id]
    void review.vote(now.attrs.id, next.length ? next : null, now.attrs.anonymous)
  }
  return <NodeViewWrapper {...takesFiles(place, () => getPos()! + 2)} className="ink-option" data-on={on || undefined} style={{ '--share': votes?.length ? chosen.length / votes.length : 0 }}
    // Someone who only votes may press anywhere on the line. A writer presses the text to change it.
    onClick={(event: MouseEvent) => { if (!editing && open && !(event.target as Element).closest('a, button, .ink-tally')) cast() }}>
    <button type="button" contentEditable={false} className="ink-vote" role={poll?.attrs.multiple ? 'checkbox' : 'radio'} aria-checked={on} aria-label={'投给 ' + label} disabled={!open} onMouseDown={event => event.preventDefault()} onClick={cast}>{on && <Check size={12} strokeWidth={3} />}</button>
    <NodeViewContent className="ink-option-text" />
    {editing && <span contentEditable={false} className="ink-option-tools"><button type="button" aria-label={'给' + label + '加图片'} title="加图片，也可以直接粘贴" onMouseDown={event => event.preventDefault()} onClick={() => picker.current?.click()}><ImagePlus size={15} strokeWidth={1.75} /></button>
      <input ref={picker} hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => {
        const files = [...event.target.files ?? []]
        event.target.value = ''
        if (files.length) place?.(files, getPos()! + 2)
      }} /></span>}
    {chosen.length > 0 && <span contentEditable={false} className="ink-tally">
      {!poll?.attrs.anonymous && <Voters option={label} names={chosen.map(vote => vote.anonymous ? undefined : vote.name)} />}
      <em aria-label={chosen.length + ' 票'}>{chosen.length}</em>
    </span>}
  </NodeViewWrapper>
}

export const pollNodes = [PollTitle, RichOption, RichPoll]
