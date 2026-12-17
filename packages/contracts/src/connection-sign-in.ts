import { z } from 'zod'

// `ticket` is what the hub keeps of the sign-in (the PKCE pair, the device code), sealed and bound to
// the person who started it: the phone carries it back, it never reads it.
export const claudeSignInStartSchema = z.object({ authorizeUrl: z.string(), ticket: z.string() })
export type ClaudeSignInStart = z.infer<typeof claudeSignInStartSchema>

// The exchange and the write happen in the same hub call, so the subscription tokens never reach
// the phone. `connectionId` signs an existing connection in again instead of adding one.
export const claudeSignInFinishInputSchema = z.object({
    code: z.string().trim().min(1),
    ticket: z.string().min(1),
    connectionId: z.string().optional(),
    name: z.string().trim().min(1).optional(),
})
export type ClaudeSignInFinishInput = z.infer<typeof claudeSignInFinishInputSchema>

export const codexSignInStartSchema = z.object({ ticket: z.string(), userCode: z.string(), verificationUrl: z.string(), pollIntervalMs: z.number(), expiresAt: z.number() })
export type CodexSignInStart = z.infer<typeof codexSignInStartSchema>

export const codexSignInPollInputSchema = z.object({
    ticket: z.string().min(1),
    connectionId: z.string().optional(),
    name: z.string().trim().min(1).optional(),
})
export type CodexSignInPollInput = z.infer<typeof codexSignInPollInputSchema>

export const codexSignInPollSchema = z.discriminatedUnion('status', [z.object({ status: z.literal('pending') }), z.object({ status: z.literal('connected'), connectionId: z.string() })])
export type CodexSignInPoll = z.infer<typeof codexSignInPollSchema>

// Grok signs in with a device code as well, and the hub answers in the same shapes: the code to type
// with a sealed ticket, then pending until the connection is stored. The tokens never leave the hub.
// `slowDown` is xAI asking for more room between polls (RFC 8628): whoever polls adds
// `GROK_SLOW_DOWN_STEP_MS` to its interval, for this poll and every one after it.
export const grokSignInStartSchema = codexSignInStartSchema
export type GrokSignInStart = CodexSignInStart
export const grokSignInPollInputSchema = codexSignInPollInputSchema
export type GrokSignInPollInput = CodexSignInPollInput
export const grokSignInPollSchema = z.discriminatedUnion('status', [z.object({ status: z.literal('pending'), slowDown: z.boolean().optional() }), z.object({ status: z.literal('connected'), connectionId: z.string() })])
export type GrokSignInPoll = z.infer<typeof grokSignInPollSchema>

// Kimi signs in with a device code too, but on the box: `kimi login` shows the code and waits for the
// person to approve it on kimi.ai, and the engine stores the connection the moment it does. The hub
// answers in Codex's shapes, `ticket` sealing the box's sign-in to the person who started it.
export const kimiSignInStartSchema = codexSignInStartSchema
export type KimiSignInStart = CodexSignInStart
export const kimiSignInPollInputSchema = codexSignInPollInputSchema
export type KimiSignInPollInput = CodexSignInPollInput
export const kimiSignInPollSchema = codexSignInPollSchema
export type KimiSignInPoll = CodexSignInPoll
