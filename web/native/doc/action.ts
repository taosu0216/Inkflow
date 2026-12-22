import type { ChainedCommands, Editor } from '@tiptap/core'
import { yUndoPluginKey } from '@tiptap/y-tiptap'

// Typing is grouped by time. A toolbar or embedded-block action must be undoable on its own.
export function action(editor: Editor, run: () => void) {
  const history = yUndoPluginKey.getState(editor.state)?.undoManager
  history?.stopCapturing()
  run()
  history?.stopCapturing()
}

export const format = (editor: Editor, change: (chain: ChainedCommands) => ChainedCommands) =>
  action(editor, () => change(editor.chain().focus()).run())

export type Box = { left: number; top: number; bottom: number }

/** Keeps a menu inside the editor. Its own container clips anything that crosses the edge. */
export function placeMenu(anchor: Box, frame: DOMRect, size: { width: number; height: number }) {
  const left = Math.max(8, Math.min(anchor.left - frame.left, frame.width - size.width - 8))
  const below = anchor.bottom - frame.top + 6
  const above = anchor.top - frame.top - size.height - 6
  const top = below + size.height <= frame.height - 8 || above < 8 ? Math.min(below, Math.max(8, frame.height - size.height - 8)) : above
  return { left, top }
}

/** Below the line, or above it, never across it. On a phone the keyboard takes the lower part of the window. */
export function fitMenu(anchor: Box, frame: DOMRect, size: { width: number; height: number }, ceiling = frame.top) {
  const bottom = Math.min(frame.bottom, window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : frame.bottom)
  const left = Math.max(8, Math.min(anchor.left - frame.left, frame.width - size.width - 8))
  // The bar at the top covers whatever reaches under it.
  const below = bottom - anchor.bottom - 14, above = anchor.top - ceiling - 14
  const down = size.height <= below || size.height > above && below >= above
  const height = Math.min(size.height, down ? below : above)
  const top = down ? anchor.bottom - frame.top + 6 : anchor.top - frame.top - height - 6
  return { left, top, ...height < size.height && { height } }
}
