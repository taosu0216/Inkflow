import { RichChoice } from './Choice'
import { compareViews } from './Compare'
import './decide.css'
import { notesViews } from './Notes'
import { verifyViews } from './Verify'

/** The nodes of `decideNodes` and the choice inside a sentence, drawn for the page. */
export const decideViews = () => [RichChoice, ...compareViews, ...verifyViews, ...notesViews]
