import { z } from 'zod'

// A turn sent from a voice call names its call: the engine keeps the coworker's CLI open from one
// turn to the next until the call ends. `thinking: 'off'` has the model answer without thinking
// first; `language` is the one the app speaks, which the coworker picks up the phone in.
export const voiceCallSchema = z.object({
    id: z.string().min(1).max(64),
    thinking: z.enum(['on', 'off']).optional(),
    language: z.string().min(2).max(16).optional(),
})
export type VoiceCall = z.infer<typeof voiceCallSchema>

// The message the phone sends when the coworker picks up: nobody said it, so no client shows it,
// and the engine reads it as the cue to greet the caller.
export const CALL_PICK_UP_MARKER = '[[call:pick-up]]'

export function isCallPickUp(text: string): boolean {
    return text.trim() === CALL_PICK_UP_MARKER
}

// What the call's recognizer is told to expect: the product and the coworker's apps, whose names it takes for
// everyday words ("Linear"). Never a person nor a coworker: the web's transcription writes first names right on
// its own, and wrong once they are in its list ("Kaori" becomes "Khaori"), and the phone's gains nothing from
// them. Bounded, since a recognizer takes a short list.
const MAX_CALL_NAMES = 50
export function callNames(brand: string, apps: readonly string[]): string[] {
    return [...new Set([brand, ...apps].map(name => name.trim()).filter(Boolean))].slice(0, MAX_CALL_NAMES)
}

// The name of the conversation a call opens, stored in English like every title the hub writes.
export const CALL_SESSION_TITLE = 'Call'
