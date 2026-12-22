import { Node } from '@tiptap/core'

/* A comparison, a check and speaker notes are written on the page like a poll. Every field is its own
 * text, so two people keep both sets of words. Content rules stay loose where two people could each
 * remove or add a part: the editor deletes a node that breaks them, for everyone. */

/** An attribute that travels with a copy of the block, so that moving it keeps it. */
const carried = (name: string, fallback: string | null = null) => ({
  default: fallback, keepOnSplit: false,
  parseHTML: (node: HTMLElement) => node.getAttribute('data-' + name) ?? fallback,
  renderHTML: (attrs: Record<string, unknown>) => attrs[name] ? { ['data-' + name]: attrs[name] } : {},
})
const height = { default: null, rendered: false }
// A page from someone else must not become something that runs here by being pasted.
const page = { default: null, rendered: false }
const tag = (element: string, type: string) => ({
  parseHTML: () => [{ tag: element + '[data-type="' + type + '"]', priority: 60 }],
  renderHTML: ({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) => [element, { ...HTMLAttributes, 'data-type': type }, 0] as const,
})
/** Plain words only, because that is what the block reads as outside the page. */
const words = (name: string, type: string) => Node.create({
  name, content: 'text*', marks: '', code: true, defining: true,
  ...tag('p', type),
  parseHTML: () => [{ tag: 'p[data-type="' + type + '"]', priority: 60, preserveWhitespace: 'full' as const }],
  renderHTML: () => ['p', { 'data-type': type, class: 'ink-' + type }, 0],
})

export const CompareTitle = words('compareTitle', 'compare-title')
export const CompareName = words('compareName', 'compare-name')
export const CompareBody = words('compareBody', 'compare-body')
export const CompareOption = Node.create({
  name: 'compareOption', content: 'compareName image* compareBody', defining: true, isolating: true, draggable: true,
  addAttributes: () => ({ id: carried('id'), recommend: { default: false, keepOnSplit: false, parseHTML: node => node.hasAttribute('data-recommend'),
    renderHTML: attrs => attrs.recommend ? { 'data-recommend': '' } : {} }, html: page }),
  ...tag('div', 'compare-option'),
})
export const Compare = Node.create({
  name: 'compare', group: 'block', content: 'compareTitle compareOption*', defining: true, isolating: true, draggable: true,
  addAttributes: () => ({ id: carried('id'), height }),
  ...tag('section', 'compare'),
})

export const VerifyClaim = words('verifyClaim', 'verify-claim')
export const VerifyReason = words('verifyReason', 'verify-reason')
export const VerifyText = words('verifyText', 'verify-text')
export const VerifyEvidence = words('verifyEvidence', 'verify-evidence')
export const VerifyShot = Node.create({
  name: 'verifyShot', content: '(image | verifyText)*', defining: true, isolating: true,
  addAttributes: () => ({ side: carried('side', 'after'), label: carried('label'), html: page }),
  ...tag('figure', 'verify-shot'),
})
export const Verify = Node.create({
  name: 'verify', group: 'block', content: 'verifyClaim (verifyReason | verifyShot | verifyEvidence)*', defining: true, isolating: true, draggable: true,
  addAttributes: () => ({ id: carried('id'), by: carried('by', 'person'), design: carried('design'), height }),
  ...tag('section', 'verify'),
})

export const SpeakerNotes = Node.create({
  name: 'speakerNotes', group: 'block', content: 'text*', marks: '', code: true, defining: true, isolating: true,
  parseHTML: () => [{ tag: 'aside[data-type="speaker-notes"]', priority: 60, preserveWhitespace: 'full' as const }],
  renderHTML: () => ['aside', { 'data-type': 'speaker-notes' }, 0],
})

export const decideNodes = [CompareTitle, CompareName, CompareBody, CompareOption, Compare, VerifyClaim, VerifyReason, VerifyText, VerifyEvidence, VerifyShot, Verify, SpeakerNotes]
