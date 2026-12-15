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

// The name of the conversation a call opens, stored in English like every title the hub writes.
export const CALL_SESSION_TITLE = 'Call'
