import { useContext, useEffect, useRef, useState } from 'react'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { Check as Tick, CircleAlert, ImagePlus, Pencil, RotateCcw, Trash2, X } from 'lucide-react'
import { fingerprint, type Check, type Picture } from '../../../../src/review'
import { ReviewContext } from '../../../review'
import { action } from '../action'
import { DocumentContext, EmbedPreview } from '../blocks'
import { Photo } from '../review'
import { findGallery, listGalleries } from '../reviewIndex'
import { newId, signature, Zoom } from './Compare'
import { blockOf } from './convert'
import { around, fieldsOf, fresh, insertBlockNode, leave, moveCaret, pastedLines, place, removeBlock, step, takesFiles } from './edit'
import { Menu } from './Menu'
import { Verify, VerifyClaim, VerifyEvidence, VerifyReason, VerifyShot, VerifyText } from './model'

/** One line to fill in, with the two buttons beside it. Everything else is added when it is wanted. */
export const insertCheck = insertBlockNode(schema => schema.nodes.verify.create({ id: newId('check'), by: 'person' }, schema.nodes.verifyClaim.create()))

const results: Record<string, string> = { pass: '已通过', reject: '已驳回', waive: '已接受不验证' }
const judges = [['person', '请人判断'], ['agent', '已经验证过'], ['gap', '没有验证']] as const

/** What a person has said about this check, and whether it still holds. */
function useVerdict(block: Check, doc: Node) {
  const review = useContext(ReviewContext)
  const verdict = review.entry(block.id), value = verdict?.value as { result: string; seen: string } | undefined
  const gallery = findGallery(doc, block.design), picked = gallery && review.entry(gallery.id)?.value
  const stale = !!value && value.seen !== fingerprint(block, picked)
  const result = value && !stale ? value.result : undefined
  // A rejected claim stays with the person until new evidence arrives and passes.
  const waiting = review.loaded && !!block.claim && !result && (block.by !== 'agent' || stale), id = block.id
  const { track } = review
  useEffect(() => id ? track(id, waiting) : undefined, [id, waiting, track])
  const judge = (result: string | null, note?: string) => void review.decide(block.id, 'verdict', result && { result, seen: fingerprint(block, picked) }, note)
  return { review, verdict, result, stale, judge, gallery, design: gallery?.options.find(option => option.id === picked) }
}
type Verdict = ReturnType<typeof useVerdict>
const stateOf = (block: Check, { result, stale }: Verdict) => result ?? (stale ? 'stale' : block.by)

function Icon({ block, verdict }: { block: Check; verdict: Verdict }) {
  const state = stateOf(block, verdict)
  return <i className="ink-vf-icon" contentEditable={false}>{state === 'reject' ? <X size={13} strokeWidth={3} />
    : state === 'pass' || state === 'waive' || state === 'agent' ? <Tick size={13} strokeWidth={3} /> : state === 'gap' || state === 'stale' ? <CircleAlert size={13} strokeWidth={2.4} /> : null}</i>
}

function Status({ block, verdict: { review, verdict, result, stale } }: { block: Check; verdict: Verdict }) {
  const text = result ? results[result] + ' · ' + signature(verdict!) : stale ? '内容更新了，请重新看' : block.by === 'agent' ? '助手已验证'
    : block.by === 'gap' ? '没有验证' : review.canDecide ? '' : '待确认'
  return <div className="ink-vf-status" contentEditable={false}>{text && <small>{text}</small>}{verdict?.note && !stale && <blockquote>{verdict.note}</blockquote>}</div>
}

function Buttons({ block, verdict: { review, result, stale, judge } }: { block: Check; verdict: Verdict }) {
  const [rejecting, reject] = useState(false)
  const [reason, write] = useState('')
  const opener = useRef<HTMLButtonElement>(null)
  if (!review.canDecide) return null
  const close = () => { reject(false); write(''); requestAnimationFrame(() => opener.current?.focus()) }
  if (rejecting) return <form className="ink-vf-reject" contentEditable={false} onSubmit={event => { event.preventDefault(); judge('reject', reason.trim() || undefined); close() }}>
    <input autoFocus aria-label="哪里不对" placeholder="哪里不对？可以不填" maxLength={1000} value={reason} onChange={event => write(event.target.value)}
      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') close() }} />
    <button type="submit">驳回</button><button type="button" onClick={close}>取消</button>
  </form>
  return <div className="ink-vf-buttons" contentEditable={false}>
    {result ? <button type="button" className="is-quiet" onClick={() => judge(null)}><RotateCcw size={13} />改主意</button> : <>
      {block.by === 'gap' ? <button type="button" disabled={!block.claim} onClick={() => judge('waive')}>接受不验证</button>
        : (block.by === 'person' || stale) && <button type="button" disabled={!block.claim} onClick={() => judge('pass')}><Tick size={14} />通过</button>}
      <button type="button" ref={opener} disabled={!block.claim} onClick={() => reject(true)}><X size={14} />{block.by === 'gap' ? '需要验证' : '驳回'}</button>
    </>}
  </div>
}

function Seen({ picture, height, name }: { picture: Picture; height: number; name: string }) {
  return <>
    {picture.image ? <Photo src={picture.image} alt={picture.label ?? name} /> : picture.html ? <EmbedPreview html={picture.html} height={height} demo /> : null}
    {picture.text && <p className="ink-verify-text">{picture.text}</p>}
  </>
}

function Design({ verdict: { gallery, design }, remove }: { verdict: Verdict; remove?: () => void }) {
  return <figure className="ink-vf-shot ink-vf-design" contentEditable={false}>
    <figcaption>{design?.label ? '选定的设计 · ' + design.label : '选定的设计'}
      {remove && <button type="button" aria-label="不对照了" title="不对照了" onClick={remove}><X size={13} /></button>}</figcaption>
    {design ? <Seen picture={design} height={260} name="选定的设计" /> : <p className="ink-missing">{gallery ? (gallery.question ? '「' + gallery.question + '」' : '那个方案对比') + '还没有选。' : '找不到对应的方案对比。'}</p>}
  </figure>
}

/** What an assistant proved stays folded away. What needs eyes is open. */
const folds = (block: Check, verdict: Verdict) => block.by === 'agent' && !verdict.stale && verdict.result !== 'reject' &&
  !!(block.evidence || block.after || block.before || block.design || block.reason)

const order = (node: Node) => node.type.name === 'verifyClaim' ? 0 : node.type.name === 'verifyReason' ? 1 : node.type.name === 'verifyShot' ? node.attrs.side === 'before' ? 2 : 3 : 4

/** Adds a part where it reads, and starts writing in it. */
function addPart(editor: Editor, at: number, part: Node) {
  action(editor, () => editor.commands.command(({ tr }) => {
    const block = tr.doc.nodeAt(at)!
    let pos = at + 1
    for (let index = 0; index < block.childCount && order(block.child(index)) <= order(part); index++) pos += block.child(index).nodeSize
    tr.insert(pos, part)
    // A reason or evidence is the field itself. A picture part holds its field inside.
    const [field] = fieldsOf(part, pos)
    if (part.isTextblock) place(tr, pos + 1 + part.content.size, -1)
    else if (field) place(tr, field.to, -1)
    return true
  }))
  editor.view.focus()
}

function CheckView({ node, editor, getPos, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const { editing, place: upload } = useContext(DocumentContext)
  const block = blockOf<Check>(node), verdict = useVerdict(block, editor.state.doc)
  const [open, show] = useState(false)
  const [inside, enter] = useState(false)
  const foldable = folds(block, verdict)
  // Typing must never land in hidden text, so a block in use stays open.
  useEffect(() => {
    if (!foldable) return
    const update = () => {
      const pos = getPos(), { from } = editor.state.selection
      enter(editor.isEditable && editor.isFocused && pos !== undefined && from > pos && from < pos + (editor.state.doc.nodeAt(pos)?.nodeSize ?? 0))
    }
    editor.on('selectionUpdate', update)
    return () => { editor.off('selectionUpdate', update) }
  }, [foldable, editor, getPos])
  const has = (name: string, side?: string) => { for (let i = 0; i < node.childCount; i++) if (node.child(i).type.name === name && (!side || node.child(i).attrs.side === side)) return true; return false }
  const { nodes } = editor.schema
  const add = (part: Node) => addPart(editor, getPos()!, part)
  const shot = (side: string) => add(nodes.verifyShot.create({ side }, nodes.verifyText.create()))
  const change = (attrs: object) => action(editor, () => updateAttributes(attrs))
  const designs = editing ? listGalleries(editor.state.doc) : []
  function judgedBy(by: string) {
    change({ by })
    if (by === 'agent' && !has('verifyEvidence') && !has('verifyShot', 'after')) add(nodes.verifyEvidence.create())
    if (by === 'gap' && !has('verifyReason')) add(nodes.verifyReason.create())
  }
  return <NodeViewWrapper {...takesFiles(upload, () => getPos()! + 2)} as="section" className="ink-review ink-vf" data-result={stateOf(block, verdict)} data-by={block.by} data-editing={editing || undefined}
    data-folded={foldable && !open && !inside || undefined} aria-label={block.claim || '验收项'}>
    <Icon block={block} verdict={verdict} />
    <div className="ink-vf-main">
      <NodeViewContent className="ink-vf-body" />
      <Status block={block} verdict={verdict} />
      {block.design && <Design verdict={verdict} remove={editing ? () => change({ design: null }) : undefined} />}
      {foldable && <button type="button" className="ink-vf-fold" contentEditable={false} aria-expanded={open || inside} onClick={() => show(!open)}>{open || inside ? '收起证据' : '查看证据'}</button>}
      <Buttons block={block} verdict={verdict} />
      {editing && <div className="ink-vf-tools" contentEditable={false}>
        {!has('verifyReason') && <button type="button" onClick={() => add(nodes.verifyReason.create())}>说明</button>}
        {!block.design && !has('verifyShot', 'before') && (designs.length ? <Menu label="对照" items={[
          ...designs.map(design => ({ title: design.question ? '方案对比：' + design.question : '上面的方案对比', run: () => change({ design: design.id }) })),
          { title: '自己填文字或图片', run: () => shot('before') }]}>对照</Menu> : <button type="button" onClick={() => shot('before')}>对照</button>)}
        {!has('verifyShot', 'after') && <button type="button" onClick={() => shot('after')}>实际结果</button>}
        {!has('verifyEvidence') && <button type="button" onClick={() => add(nodes.verifyEvidence.create())}>证据</button>}
        <Menu label="由谁判断" items={judges.map(([by, title]) => ({ title, chosen: block.by === by, run: () => judgedBy(by) }))}>{judges.find(([by]) => by === block.by)![1]}</Menu>
        <button type="button" className="ink-vf-remove" aria-label="删除验收项" title="删除验收项" onClick={() => action(editor, deleteNode)}><Trash2 size={14} /></button>
      </div>}
    </div>
  </NodeViewWrapper>
}

function ShotView({ node, editor, getPos, deleteNode }: ReactNodeViewProps) {
  const { editing, place: upload } = useContext(DocumentContext)
  const picker = useRef<HTMLInputElement>(null)
  const side = node.attrs.side === 'before' ? 'before' : 'after', html = node.attrs.html ? String(node.attrs.html) : undefined
  const title = node.attrs.label ? String(node.attrs.label) : side === 'before' ? '原来定的样子' : '实际结果'
  return <NodeViewWrapper {...takesFiles(upload, () => getPos()! + 1)} as="figure" className="ink-vf-shot" data-side={side}>
    <figcaption contentEditable={false}>{title}{editing && <>
      <button type="button" aria-label={'给' + title + '加图片'} title="加图片，也可以直接粘贴或拖进来" onClick={() => picker.current!.click()}><ImagePlus size={13} /></button>
      <button type="button" aria-label={'删除' + title} title="删除" onClick={() => action(editor, deleteNode)}><X size={13} /></button>
      <input ref={picker} hidden multiple type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => {
        const files = [...event.target.files ?? []]
        event.target.value = ''
        if (files.length) upload?.(files, getPos()! + 1)
      }} />
    </>}</figcaption>
    <NodeViewContent className="ink-vf-seen" />
    {html && <div contentEditable={false}><EmbedPreview html={html} height={260} demo /></div>}
  </NodeViewWrapper>
}

function enter(editor: Editor) {
  const here = around(editor.state, 'verify')
  if (!here) return false
  const { $from, empty } = editor.state.selection, part = $from.parent.type.name, text = $from.parent.textContent
  if (part === 'verifyClaim') {
    if (!here.node.textContent && here.node.childCount === 1) return removeBlock(editor, here.at)
    // A list of things to confirm grows like a list.
    action(editor, () => editor.commands.command(({ tr, state }) => {
      const tail = text.slice($from.parentOffset), { verify, verifyClaim } = state.schema.nodes
      if (tail) tr.delete($from.pos, $from.end())
      const end = tr.mapping.map(here.at + here.node.nodeSize, -1)
      tr.insert(end, verify.create({ id: newId('check'), by: 'person' }, verifyClaim.create(null, tail ? state.schema.text(tail) : null)))
      place(tr, end + 2)
      return true
    }))
    return true
  }
  const several = part === 'verifyText' || part === 'verifyEvidence'
  const done = !several || empty && (!text || $from.parentOffset === text.length && text.endsWith('\n'))
  if (!done) return false
  if (several && text) editor.commands.deleteRange({ from: $from.pos - 1, to: $from.pos })
  const now = around(editor.state, 'verify')!
  return step(editor, now.node, now.at, 1) || leave(editor, now.at, true)
}

function backspace(editor: Editor) {
  const { $from, empty } = editor.state.selection, here = around(editor.state, 'verify')
  if (!here || !empty || $from.parentOffset) return false
  const part = $from.parent.type.name
  if (part === 'verifyClaim') return !here.node.textContent && here.node.childCount === 1 ? removeBlock(editor, here.at) : true
  const shot = around(editor.state, 'verifyShot')
  const gone = shot ? !shot.node.textContent && shot.node.childCount === 1 && !shot.node.attrs.html : !$from.parent.content.size
  if (!gone) { step(editor, here.node, here.at, -1); return true }
  const from = shot ? shot.at : $from.before(), size = shot ? shot.node.nodeSize : $from.parent.nodeSize
  step(editor, here.node, here.at, -1)
  action(editor, () => editor.commands.command(({ tr }) => { tr.delete(from, from + size); return true }))
  return true
}

/** Several pasted lines are several things to confirm. */
function pasteChecks(editor: Editor, text: string) {
  const { $from } = editor.state.selection, here = around(editor.state, 'verify'), part = $from.parent.type.name
  if (!here || part === 'verifyText' || part === 'verifyEvidence' || !/[\n\t]/.test(text.trim())) return false
  const lines = pastedLines(text).map(cells => cells.join(' ').slice(0, 300))
  if (part !== 'verifyClaim') return editor.commands.insertContent({ type: 'text', text: lines.join(' ') })
  action(editor, () => editor.commands.command(({ tr, state }) => {
    const [first, ...rest] = lines, { verify, verifyClaim } = state.schema.nodes
    tr.insertText(first)
    let end = tr.mapping.map(here.at + here.node.nodeSize, -1)
    for (const line of rest) {
      const next = verify.create({ id: 'check-' + fresh(), by: 'person' }, verifyClaim.create(null, state.schema.text(line)))
      tr.insert(end, next)
      end += next.nodeSize
    }
    if (rest.length) place(tr, end - 2, -1)
    return true
  }))
  return true
}

const RichVerify = Verify.extend({
  addNodeView: () => ReactNodeViewRenderer(CheckView),
  addProseMirrorPlugins() {
    const { editor } = this
    return [new Plugin({ props: {
      handlePaste: (_, event) => !event.clipboardData?.files.length && pasteChecks(editor, event.clipboardData?.getData('text/plain') ?? ''),
    } })]
  },
  addKeyboardShortcuts() {
    const { editor } = this
    const here = () => around(editor.state, 'verify')
    const out = (newLine = false) => { const block = here(); return !!block && leave(editor, block.at, newLine) }
    return {
      Enter: () => enter(editor),
      'Shift-Enter': () => !!here() && (['verifyText', 'verifyEvidence'].includes(editor.state.selection.$from.parent.type.name) ? editor.commands.insertContent({ type: 'text', text: '\n' }) : true),
      'Mod-Enter': () => out(true),
      Escape: () => out(),
      Tab: () => { const block = here(); return !!block && (step(editor, block.node, block.at, 1) || leave(editor, block.at, true)) },
      'Shift-Tab': () => { const block = here(); if (!block) return false; step(editor, block.node, block.at, -1); return true },
      Backspace: () => backspace(editor),
      Delete: () => { const { $from, empty } = editor.state.selection; return !!here() && empty && $from.parentOffset === $from.parent.content.size },
    }
  },
})

/** A check stored as one value by an earlier version. It can be judged as before and turns editable in place. */
export function StoredCheck({ block, doc, editing, convert }: { block: Check; doc: Node; editing: boolean; convert: () => void }) {
  const verdict = useVerdict(block, doc), [open, show] = useState(false), [large, enlarge] = useState<Picture>()
  const foldable = folds(block, verdict)
  const shot = (picture: Picture, title: string) => <figure className="ink-vf-shot">
    <figcaption>{picture.label ?? title}{(picture.image || picture.html) && <button type="button" aria-label={'放大' + title} title="放大" onClick={() => enlarge(picture)}>放大</button>}</figcaption>
    <Seen picture={picture} height={block.height ?? 260} name={title} />
  </figure>
  return <div className="ink-vf" data-result={stateOf(block, verdict)} data-by={block.by} data-folded={foldable && !open || undefined}>
    <Icon block={block} verdict={verdict} />
    <div className="ink-vf-main">
      <p className="ink-verify-claim">{block.claim}</p>
      <Status block={block} verdict={verdict} />
      {block.reason && <p className="ink-verify-reason">{block.reason}</p>}
      {block.design && <Design verdict={verdict} />}
      {block.before && shot(block.before, '原来定的样子')}
      {block.after && shot(block.after, '实际结果')}
      {block.evidence && <pre className="ink-verify-evidence">{block.evidence}</pre>}
      {foldable && <button type="button" className="ink-vf-fold" aria-expanded={open} onClick={() => show(!open)}>{open ? '收起证据' : '查看证据'}</button>}
      <Buttons block={block} verdict={verdict} />
      {editing && <div className="ink-vf-tools"><button type="button" onClick={convert}><Pencil size={13} />编辑</button></div>}
    </div>
    {large && <Zoom label={large.label ?? '图片'} image={large.image} html={large.html} close={() => enlarge(undefined)} />}
  </div>
}

export const verifyViews = [VerifyClaim, VerifyReason, VerifyText, VerifyEvidence, VerifyShot.extend({ addNodeView: () => ReactNodeViewRenderer(ShotView) }), RichVerify]
