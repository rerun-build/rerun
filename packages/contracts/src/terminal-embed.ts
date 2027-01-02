import { z } from 'zod'

import { terminalKindSchema } from './remote-terminal.js'

// The terminal the mobile app shows, drawn by a page of the hub in a web view. The app hands over what
// to draw as `window.rerunTerminal`. Only the app has a session: the page asks it for the socket of each
// opening with a `connect`, and the app calls `window.rerunTerminalAnswer` with the same `id`.
export const terminalEmbedSchema = z.object({ kind: terminalKindSchema, title: z.string() })
export type TerminalEmbed = z.infer<typeof terminalEmbedSchema>

export const terminalEmbedMessageSchema = z.object({ kind: z.literal('connect'), id: z.number() })
export type TerminalEmbedMessage = z.infer<typeof terminalEmbedMessageSchema>

// `denied`: asking again gives the same answer.
export const terminalEmbedAnswerSchema = z.union([z.object({ id: z.number(), socketUrl: z.string() }), z.object({ id: z.number(), error: z.string(), denied: z.boolean() })])
export type TerminalEmbedAnswer = z.infer<typeof terminalEmbedAnswerSchema>
