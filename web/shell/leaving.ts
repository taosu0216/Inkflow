// What has to happen before a work leaves the screen for another one.

/** Anything that would lose words with the page closed says so through beforeunload. Moving on asks the same question. */
export const safeToLeave = () => dispatchEvent(new Event('beforeunload', { cancelable: true }))

let underway = 0
addEventListener('beforeunload', event => { if (underway) event.preventDefault() })
/** Something on its way that a closed page, or another work, would drop. */
export async function hold<T>(work: Promise<T>) {
  underway++
  try { return await work } finally { underway-- }
}

/** Fields write what they hold when the keyboard leaves them. A draft kept elsewhere listens for the event. */
export function commitDrafts() {
  const at = document.activeElement
  if (at instanceof HTMLElement && (at.isContentEditable || at.matches('input, textarea'))) at.blur()
  dispatchEvent(new Event('inkflow:leaving'))
}

/** `stuck` could not be written and stays open. `page` leaves by loading a page, so that the browser asks first. */
export type Left = 'written' | 'stuck' | 'page'
type Work = { leave: () => Promise<Left>; clean: () => boolean }
let onScreen: Work | undefined

export function holdWork(work: Work) {
  onScreen = work
  return () => { if (onScreen === work) onScreen = undefined }
}
export const leaveWork = async (): Promise<Left> => onScreen ? onScreen.leave() : 'written'
export const workClean = () => onScreen?.clean() ?? true
