import { useContext, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import type { Node, Schema } from '@tiptap/pm/model'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { Check as Tick, GripVertical, ImagePlus, Maximize2, Pencil, Plus, Star, Trash2 } from 'lucide-react'
import type { Gallery } from '../../../../src/review'
import { ReviewContext } from '../../../review'
import { tint } from '../../mark'
import { action } from '../action'
import { Dialog, DocumentContext, EmbedPreview } from '../blocks'
import { Photo } from '../review'
import { blockOf } from './convert'
import { around, fieldsOf, fresh, insertBlockNode, leave, moveCaret, pastedLines, place, removeBlock, step, takesFiles } from './edit'
import { Compare, CompareBody, CompareName, CompareOption, CompareTitle } from './model'

const limit = 8
const card = (schema: Schema, name = '', body = '') => schema.nodes.compareOption.create({ id: fresh() }, [
  schema.nodes.compareName.create(null, name ? schema.text(name) : null), schema.nodes.compareBody.create(null, body ? schema.text(body) : null)])
export const newId = (prefix: string) => prefix + '-' + fresh()

/** Two empty cards side by side. */
export const insertCompare = insertBlockNode(schema => schema.nodes.compare.create({ id: newId('choice') }, [schema.nodes.compareTitle.create(), card(schema), card(schema)]))

const cardsOf = (block: Node) => Array.from({ length: block.childCount }, (_, index) => block.child(index)).filter(node => node.type.name === 'compareOption')
const blank = (option: Node) => !option.textContent && option.childCount === 2 && !option.attrs.html
const unused = (block: Node) => cardsOf(block).every(blank) && !block.firstChild?.textContent

/** Where each card of the block starts. */
function starts(block: Node, at: number) {
  const found: number[] = []
  block.forEach((node, offset) => { if (node.type.name === 'compareOption') found.push(at + 1 + offset) })
  return found
}

function addCard(editor: Editor, at: number) {
  action(editor, () => editor.commands.command(({ tr, state }) => {
    const block = tr.doc.nodeAt(at)!, end = at + block.nodeSize - 1
    if (cardsOf(block).length >= limit) return false
    tr.insert(end, card(state.schema))
    place(tr, end + 2)
    return true
  }))
  editor.view.focus()
  return true
}

/** Enter goes to the next field to fill. */
function enter(editor: Editor) {
  const here = around(editor.state, 'compare')
  if (!here) return false
  const { $from, empty } = editor.state.selection, part = $from.parent.type.name, text = $from.parent.textContent
  const fields = fieldsOf(here.node, here.at), index = fields.findIndex(field => editor.state.selection.from >= field.from && editor.state.selection.from <= field.to)
  if (part === 'compareBody') {
    // A description may have several lines. A second Enter on an empty one moves on.
    const done = empty && (!text || $from.parentOffset === text.length && text.endsWith('\n'))
    if (!done) return false
    if (text) editor.commands.deleteRange({ from: $from.pos - 1, to: $from.pos })
    const now = around(editor.state, 'compare')!, next = fieldsOf(now.node, now.at)[index + 1]
    return next ? moveCaret(editor, next.to, -1) : leave(editor, now.at, true)
  }
  const next = fields[index + 1]
  return next ? moveCaret(editor, next.to, -1) : addCard(editor, here.at)
}

function backspace(editor: Editor) {
  const { $from, empty } = editor.state.selection, here = around(editor.state, 'compare')
  if (!here || !empty || $from.parentOffset) return false
  const option = around(editor.state, 'compareOption'), part = $from.parent.type.name
  if (part === 'compareTitle') return unused(here.node) ? removeBlock(editor, here.at) : true
  if (part === 'compareName' && option && blank(option.node)) {
    if (cardsOf(here.node).length > 2) {
      action(editor, () => editor.commands.command(({ tr }) => {
        tr.delete(option.at, option.at + option.node.nodeSize)
        place(tr, option.at - 1, -1)
        return true
      }))
      return true
    }
    if (unused(here.node)) return removeBlock(editor, here.at)
  }
  step(editor, here.node, here.at, -1)
  return true
}

/** Moves the card in use one place earlier or later. */
function shift(editor: Editor, way: 1 | -1) {
  const here = around(editor.state, 'compare'), option = around(editor.state, 'compareOption')
  if (!here || !option) return false
  const list = starts(here.node, here.at), index = list.indexOf(option.at), other = here.node.maybeChild(option.index + way)
  if (!other || other.type.name !== 'compareOption' || index < 0) return true
  const inside = editor.state.selection.from - option.at
  action(editor, () => editor.commands.command(({ tr }) => {
    tr.delete(option.at, option.at + option.node.nodeSize)
    const to = way < 0 ? list[index - 1] : option.at + other.nodeSize
    tr.insert(to, option.node)
    place(tr, to + inside)
    return true
  }))
  return true
}

/** Several pasted lines are several cards. A second column from a sheet is the description. */
function pasteCards(editor: Editor, text: string) {
  const { $from } = editor.state.selection, here = around(editor.state, 'compare'), option = around(editor.state, 'compareOption')
  if (!here) return false
  const part = $from.parent.type.name, lines = pastedLines(text)
  if (part === 'compareBody' || !/[\n\t]/.test(text.trim())) return false
  if (part === 'compareTitle' || !option) { editor.commands.insertContent({ type: 'text', text: lines.map(cells => cells.join(' ')).join(' ') }); return true }
  const { schema } = editor.state, tr = editor.state.tr, fill = blank(option.node)
  const room = limit - cardsOf(here.node).length + (fill ? 1 : 0)
  if (room < 1) return true
  const added = lines.slice(0, room).map(([name, ...rest]) => card(schema, name.slice(0, 200), rest.filter(Boolean).join('\n')))
  const from = fill ? option.at : option.at + option.node.nodeSize
  tr.replaceWith(from, option.at + option.node.nodeSize, added)
  place(tr, from + added.reduce((size, node) => size + node.nodeSize, 0) - 1, -1)
  action(editor, () => editor.view.dispatch(tr))
  return true
}

/** Cards come and go by pasting and copying. Each needs one name of its own for the choice to follow. */
function names(transactions: readonly Transaction[], _: EditorState, state: EditorState) {
  if (!transactions.some(tr => tr.docChanged && !tr.getMeta(ySyncPluginKey)?.isChangeOrigin)) return null
  const tr = state.tr
  state.doc.descendants((node, at) => {
    if (node.type.name !== 'compare') return !node.isTextblock
    const seen = new Set<string>()
    let recommended = false
    node.forEach((option, offset) => {
      if (option.type.name !== 'compareOption') return
      if (!option.attrs.id || seen.has(option.attrs.id)) tr.setNodeAttribute(at + 1 + offset, 'id', fresh())
      else seen.add(option.attrs.id)
      if (option.attrs.recommend && recommended) tr.setNodeAttribute(at + 1 + offset, 'recommend', false)
      recommended ||= option.attrs.recommend
    })
    return false
  })
  return tr.docChanged ? tr : null
}

const RichCompare = Compare.extend({
  addNodeView: () => ReactNodeViewRenderer(CompareView),
  addProseMirrorPlugins() {
    const { editor } = this
    return [new Plugin({ appendTransaction: names, props: {
      handlePaste: (_, event) => !event.clipboardData?.files.length && pasteCards(editor, event.clipboardData?.getData('text/plain') ?? ''),
    } })]
  },
  addKeyboardShortcuts() {
    const { editor } = this
    const here = () => around(editor.state, 'compare')
    const out = (newLine = false) => { const block = here(); return !!block && leave(editor, block.at, newLine) }
    return {
      Enter: () => enter(editor),
      'Shift-Enter': () => !!here() && (editor.state.selection.$from.parent.type.name === 'compareBody' ? editor.commands.insertContent({ type: 'text', text: '\n' }) : true),
      'Mod-Enter': () => out(true),
      Escape: () => out(),
      Tab: () => {
        const block = here()
        if (!block || step(editor, block.node, block.at, 1)) return !!block
        const last = cardsOf(block.node).at(-1)
        return last && !blank(last) && cardsOf(block.node).length < limit ? addCard(editor, block.at) : leave(editor, block.at, true)
      },
      'Shift-Tab': () => { const block = here(); if (!block) return false; step(editor, block.node, block.at, -1); return true },
      Backspace: () => backspace(editor),
      // Deleting forward must not pull the next field into this one.
      Delete: () => { const { $from, empty } = editor.state.selection; return !!here() && empty && $from.parentOffset === $from.parent.content.size },
      'Mod-Shift-ArrowUp': () => shift(editor, -1),
      'Mod-Shift-ArrowDown': () => shift(editor, 1),
    }
  },
})

/** What the chosen card and the waiting count need. Kept apart from the view so that both views share it. */
export function usePick(id: string, ready: boolean) {
  const review = useContext(ReviewContext)
  // Cards nobody has filled in yet wait for their writer, not for a choice.
  const chosen = review.entry(id), waiting = review.loaded && ready && !chosen
  const { track } = review
  useEffect(() => id ? track(id, waiting) : undefined, [id, waiting, track])
  return { ...review, chosen }
}

export const signature = (entry: { author: string; round?: number }) => entry.author + (entry.round === undefined ? ' · 还没提交' : '')

/** Who picked, in the person's colour. */
const Picker = ({ entry }: { entry: { author: string; round?: number } }) => <span className="ink-cmp-picker" role="status" title={entry.author + ' 选了这个'}>
  <b style={{ background: tint(entry.author) }} aria-hidden="true">{Array.from(entry.author)[0]}</b>{signature(entry)}</span>

export function Radio({ checked, label, tabbable, pick, groupArrows }: { checked: boolean; label: string; tabbable: boolean; pick: () => void
  groupArrows: (step: 1 | -1) => void }) {
  return <button type="button" contentEditable={false} className="ink-cmp-radio" role="radio" aria-checked={checked} aria-label={'选 ' + label} tabIndex={tabbable ? 0 : -1}
    onMouseDown={event => event.preventDefault()} onClick={pick}
    onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
      const way = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as const)[event.key as 'ArrowUp']
      if (!way) return
      event.preventDefault()
      event.stopPropagation()
      groupArrows(way)
    }} />
}

/** A radio group is one stop for the Tab key. The arrows move inside it and choose. */
/** Cards share the width evenly: up to three in a row, and four as two pairs. */
const columns = (cards: number) => ({ '--cols': cards < 4 ? Math.max(1, cards) : cards === 4 ? 2 : cards < 7 ? 3 : 4 }) as CSSProperties

export function nextRadio(from: Element, way: 1 | -1) {
  const list = [...from.closest('.ink-cmp')!.querySelectorAll<HTMLElement>('.ink-cmp-radio')]
  const next = list[(list.indexOf(document.activeElement as HTMLElement) + way + list.length) % list.length]
  next.focus()
  next.click()
}

export function Zoom({ label, image, html, close }: { label: string; image?: string; html?: string; close: () => void }) {
  return <Dialog label={label} close={close}><div className="ink-zoom">
    {image ? <Photo src={image} alt={label} /> : html ? <EmbedPreview html={html} height={Math.round(innerHeight * .68)} demo /> : null}
    <footer><button type="button" onClick={close}>关闭</button></footer></div></Dialog>
}

const imageOf = (option: Node) => {
  for (let index = 0; index < option.childCount; index++) if (option.child(index).type.name === 'image') {
    try { return String(JSON.parse(option.child(index).attrs.data).src) } catch { return }
  }
}

function CardView({ node, editor, getPos }: ReactNodeViewProps) {
  const { editing, place: upload } = useContext(DocumentContext), review = useContext(ReviewContext)
  const picker = useRef<HTMLInputElement>(null)
  const [large, enlarge] = useState(false)
  const at = getPos(), $at = at === undefined ? undefined : editor.state.doc.resolve(at), block = $at?.parent
  const blockId = String(block?.attrs.id ?? ''), id = String(node.attrs.id), chosen = review.entry(blockId), picked = chosen?.value === id
  const name = node.firstChild!.textContent, label = name || '这个方案', image = imageOf(node), html = node.attrs.html ? String(node.attrs.html) : undefined
  const pick = () => void review.decide(blockId, 'pick', review.entry(blockId)?.value === id ? null : id)
  const change = (run: () => void) => action(editor, () => { run(); editor.view.focus() })
  function recommend() {
    const pos = getPos()!, $pos = editor.state.doc.resolve(pos), tr = editor.state.tr
    $pos.parent.forEach((option, offset) => { if (option.type.name === 'compareOption') tr.setNodeAttribute($pos.start() + offset, 'recommend', $pos.start() + offset === pos && !node.attrs.recommend) })
    change(() => editor.view.dispatch(tr))
  }
  return <NodeViewWrapper {...takesFiles(upload, () => getPos()! + 2)} className="ink-cmp-card" data-picked={picked || undefined}
    // Someone who only chooses may press anywhere on the card. A writer presses the words to change them.
    onClick={(event: MouseEvent) => { if (!editing && review.canDecide && !(event.target as Element).closest('a, button, .ink-embed-preview') && !getSelection()?.toString()) pick() }}>
    {review.canDecide ? <Radio checked={picked} label={label} tabbable={chosen ? picked : $at?.index() === 1} pick={pick}
      groupArrows={way => nextRadio(document.activeElement!, way)} />
      : <span contentEditable={false} className="ink-cmp-radio" data-checked={picked || undefined}>{picked && <Tick size={11} strokeWidth={3.5} />}</span>}
    <NodeViewContent className="ink-cmp-fields" />
    {html && <div contentEditable={false} className="ink-cmp-page"><EmbedPreview html={html} height={Number(block?.attrs.height) || 200} demo /></div>}
    {(editing || node.attrs.recommend || picked || image || html) && <div contentEditable={false} className="ink-cmp-foot">
    {node.attrs.recommend && <em>推荐</em>}{chosen && picked && <Picker entry={chosen} />}
    <span className="ink-cmp-tools">
      {(image || html) && <button type="button" aria-label={'放大' + label} title="放大" onClick={() => enlarge(true)}><Maximize2 size={14} /></button>}
      {editing && <>
        <button type="button" aria-pressed={!!node.attrs.recommend} aria-label={'推荐' + label} title={node.attrs.recommend ? '取消推荐' : '标为推荐'} onClick={recommend}><Star size={14} /></button>
        <button type="button" aria-label={'给' + label + (image ? '换图片' : '加图片')} title={(image ? '换图片' : '加图片') + '，也可以直接粘贴或拖进来'} onClick={() => picker.current!.click()}><ImagePlus size={14} /></button>
        <span data-drag-handle="" className="ink-cmp-grip" title="拖动调整顺序，或按 ⌘/Ctrl Shift ↑↓"><GripVertical size={14} /></span>
        <button type="button" className="ink-cmp-remove" aria-label={'删除' + label} title="删除这个方案" onClick={() => change(() => { const pos = getPos()!; editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize)) })}><Trash2 size={14} /></button>
        <input ref={picker} hidden multiple type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => {
          const files = [...event.target.files ?? []]
          event.target.value = ''
          if (files.length) upload?.(files, getPos()! + 2)
        }} />
      </>}
    </span></div>}
    {large && <Zoom label={label} image={image} html={html} close={() => enlarge(false)} />}
  </NodeViewWrapper>
}

function CompareView({ node, editor, getPos, deleteNode }: ReactNodeViewProps) {
  const { editing } = useContext(DocumentContext)
  const block = blockOf<Gallery>(node), cards = block.options.length
  const { canDecide } = usePick(block.id, block.options.some(option => option.label || option.image || option.html || option.text))
  // Two people can each remove one of the last two cards. An empty one takes their place.
  useEffect(() => { if (!cards && editing) addCard(editor, getPos()!) }, [cards, editing])
  return <NodeViewWrapper as="section" className="ink-review ink-cmp" data-cards={cards} data-editing={editing || undefined} data-votable={!editing && canDecide || undefined}
    aria-label={block.question || '方案对比'} style={columns(cards)}>
    <div className="ink-cmp-row" role={canDecide ? 'radiogroup' : undefined} aria-label={block.question || '方案对比'}>
      <NodeViewContent className="ink-cmp-body" />
      {editing && cards < limit && <button type="button" contentEditable={false} className="ink-cmp-add" aria-label="加一个方案" title="加一个方案"
        onClick={() => addCard(editor, getPos()!)}><Plus size={16} /></button>}
    </div>
    {editing && <footer contentEditable={false}>
      <button type="button" aria-label="删除方案对比" title="删除方案对比" onClick={() => action(editor, deleteNode)}><Trash2 size={14} /></button>
    </footer>}
  </NodeViewWrapper>
}

/** A comparison stored as one value by an earlier version. It reads as before and turns editable in place. */
export function StoredCompare({ block, editing, convert }: { block: Gallery; editing: boolean; convert: () => void }) {
  const { canDecide, chosen, decide } = usePick(block.id, true)
  const [large, enlarge] = useState<Gallery['options'][number]>()
  const at = Math.max(0, block.options.findIndex(option => option.id === chosen?.value))
  return <div className="ink-cmp" data-votable={canDecide || undefined} style={columns(block.options.length)}>
    {block.question && <p className="ink-compare-title">{block.question}</p>}
    <div className="ink-cmp-row" role={canDecide ? 'radiogroup' : undefined} aria-label={block.question || '方案对比'}>
      <div className="ink-cmp-body ink-cmp-stored">{block.options.map((option, index) => {
        const picked = chosen?.value === option.id, pick = () => void decide(block.id, 'pick', picked ? null : option.id)
        return <div key={option.id} className="ink-cmp-card" data-picked={picked || undefined}>
          {canDecide ? <Radio checked={picked} label={option.label} tabbable={index === at} pick={pick} groupArrows={way => nextRadio(document.activeElement!, way)} />
            : <span className="ink-cmp-radio" data-checked={picked || undefined}>{picked && <Tick size={11} strokeWidth={3.5} />}</span>}
          <div className="ink-cmp-fields">
            <p className="ink-compare-name">{option.label}</p>
            {option.image && <Photo src={option.image} alt={option.label} />}
            {(option.text || option.note) && <p className="ink-compare-body">{[option.text, option.note].filter(Boolean).join('\n')}</p>}
          </div>
          {option.html && <div className="ink-cmp-page"><EmbedPreview html={option.html} height={block.height ?? 200} demo /></div>}
          {(block.recommend === option.id || picked || option.image || option.html) && <div className="ink-cmp-foot">
            {block.recommend === option.id && <em>推荐</em>}{chosen && picked && <Picker entry={chosen} />}
            {(option.image || option.html) && <span className="ink-cmp-tools"><button type="button" aria-label={'放大' + option.label} title="放大" onClick={() => enlarge(option)}><Maximize2 size={14} /></button></span>}
          </div>}
        </div>
      })}</div>
    </div>
    {editing && <footer><button type="button" onClick={convert}><Pencil size={13} />编辑</button></footer>}
    {large && <Zoom label={large.label} image={large.image} html={large.html} close={() => enlarge(undefined)} />}
  </div>
}

export const compareViews = [CompareTitle, CompareName, CompareBody, CompareOption.extend({ addNodeView: () => ReactNodeViewRenderer(CardView) }), RichCompare]
