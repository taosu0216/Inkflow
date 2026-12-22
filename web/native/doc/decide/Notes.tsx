import { useContext } from 'react'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Extension, type Editor } from '@tiptap/core'
import { MicVocal } from 'lucide-react'
import { DocumentContext } from '../blocks'
import { around, insertBlockNode, leave, moveCaret, removeBlock } from './edit'
import { SpeakerNotes } from './model'

export const insertNotes = insertBlockNode(schema => schema.nodes.speakerNotes.create(), 1)

function NotesView() {
  const { editing } = useContext(DocumentContext)
  // The words are for whoever is speaking. Readers and the big screen never show them.
  return <NodeViewWrapper as="aside" className="ink-speaker" hidden={!editing || undefined} aria-label="演讲者备注">
    <span contentEditable={false} title="只有能编辑的人看得到"><MicVocal size={15} /></span>
    <NodeViewContent className="ink-speaker-text" />
  </NodeViewWrapper>
}

function backspace(editor: Editor) {
  const here = around(editor.state, 'speakerNotes'), { $from, empty } = editor.state.selection
  if (!here || !empty || $from.parentOffset) return false
  if (!here.node.content.size) return removeBlock(editor, here.at)
  return true
}

const RichNotes = SpeakerNotes.extend({
  addNodeView: () => ReactNodeViewRenderer(NotesView),
  addKeyboardShortcuts() {
    const { editor } = this
    const here = () => around(editor.state, 'speakerNotes')
    const out = (newLine = false) => { const block = here(); return !!block && leave(editor, block.at, newLine) }
    return {
      // An empty line at the end finishes the note.
      Enter: () => {
        const block = here(), { $from, empty } = editor.state.selection, text = $from.parent.textContent
        if (!block || !empty || $from.parentOffset !== text.length || !text.endsWith('\n')) return false
        editor.commands.deleteRange({ from: $from.pos - 1, to: $from.pos })
        return out(true)
      },
      'Shift-Enter': () => !!here() && editor.commands.insertContent({ type: 'text', text: '\n' }),
      'Mod-Enter': () => out(true),
      Escape: () => out(),
      Tab: () => out(),
      Backspace: () => backspace(editor),
      Delete: () => { const { $from, empty } = editor.state.selection; return !!here() && empty && $from.parentOffset === $from.parent.content.size },
    }
  },
})

/** Backspace at the start of the line after one of these blocks goes back into it, instead of doing nothing. */
export const BackInto = Extension.create({
  name: 'backInto',
  addKeyboardShortcuts() {
    const { editor } = this
    return { Backspace: () => {
      const { $from, empty } = editor.state.selection
      if (!empty || $from.parentOffset || !$from.depth || $from.parent.type.name !== 'paragraph') return false
      const before = editor.state.doc.resolve($from.before()).nodeBefore
      if (!before || !['compare', 'verify', 'speakerNotes'].includes(before.type.name)) return false
      const from = $from.before(), end = $from.after()
      // An empty line goes. A line with words stays, so none of them move into a private note.
      if (!$from.parent.content.size && $from.node(-1).childCount > 1) return editor.commands.command(({ tr }) => { tr.delete(from, end); return true }) && moveCaret(editor, from - 1, -1)
      return moveCaret(editor, from - 1, -1)
    } }
  },
})

export const notesViews = [RichNotes, BackInto]
