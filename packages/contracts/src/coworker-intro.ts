import { messageText } from './message-text.js'

// The message the hub sends for a coworker just created with a name and no job to speak first: nobody
// wrote it, so no client shows it, and the engine reads it as the cue to introduce itself and ask what
// it should do.
export const COWORKER_INTRO_MARKER = '[[coworker:intro]]'

export function isCoworkerIntro(text: string): boolean {
    return text.trim() === COWORKER_INTRO_MARKER
}

export function isCoworkerIntroMessage(message: { role: string; parts: readonly { type: string; text?: string }[] }): boolean {
    return message.role === 'user' && isCoworkerIntro(messageText(message))
}
