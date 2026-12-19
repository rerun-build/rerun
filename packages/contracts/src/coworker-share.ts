import { z } from 'zod'

// The cards a shared coworker is told in, in the order they play.
export const COWORKER_SHARE_CARDS = ['portrait', 'start', 'work', 'apps', 'hour', 'invite'] as const
export const coworkerShareCardSchema = z.enum(COWORKER_SHARE_CARDS)
export type CoworkerShareCardId = z.infer<typeof coworkerShareCardSchema>

export const COWORKER_SHARE_FORMATS = ['story', 'square'] as const
export const coworkerShareFormatSchema = z.enum(COWORKER_SHARE_FORMATS)
export type CoworkerShareFormat = z.infer<typeof coworkerShareFormatSchema>

// GET /api/v1/agents/{id}/share: the cards of the coworker, the address its public page has (already
// on the cards before it is public), and whether it is public.
export const coworkerShareViewSchema = z.object({
    name: z.string(),
    link: z.string(),
    shared: z.boolean(),
    cards: z.array(coworkerShareCardSchema),
})
export type CoworkerShareView = z.infer<typeof coworkerShareViewSchema>

// POST /api/v1/agents/{id}/share: the page is public, its numbers frozen as they are now.
export const coworkerSharedSchema = z.object({ link: z.string() })

// GET /api/v1/agents/{id}/share/card: one card as a picture, 1080 px wide.
export const coworkerShareCardQuerySchema = z.object({ card: coworkerShareCardSchema, format: coworkerShareFormatSchema })
