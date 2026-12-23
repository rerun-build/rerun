import { z } from 'zod'

// A block the mobile app cannot draw on Hermes (a Mermaid diagram, a KaTeX formula), drawn by a page of
// the hub in a web view. The app hands over its source as a global (`window.rerunDiagram`,
// `window.rerunMath`); the page answers with the height it drew, or that it could not.
export const hubEmbedSchema = z.object({ source: z.string(), theme: z.enum(['light', 'dark']) })
export type HubEmbed = z.infer<typeof hubEmbedSchema>

export const hubEmbedMessageSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('drawn'), height: z.number().positive() }), z.object({ kind: z.literal('failed') })])
export type HubEmbedMessage = z.infer<typeof hubEmbedMessageSchema>
