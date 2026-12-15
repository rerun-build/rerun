import { messageText } from './message-text.js'
import { isCallPickUp } from './voice-call.js'

// The message the hub sends for a coworker just created with a name and no job to speak first: nobody
// wrote it, so no client shows it, and the engine reads it as the cue to introduce itself and ask what
// it should do.
export const COWORKER_INTRO_MARKER = '[[coworker:intro]]'

export function isCoworkerIntro(text: string): boolean {
    return text.trim() === COWORKER_INTRO_MARKER
}

// A message Rerun sent in the user's place (the intro of a new coworker, the pick-up of a call): no
// client shows it.
export function isUnwrittenCueMessage(message: { role: string; parts: readonly { type: string; text?: string }[] }): boolean {
    if (message.role !== 'user') return false
    const text = messageText(message)
    return isCoworkerIntro(text) || isCallPickUp(text)
}
