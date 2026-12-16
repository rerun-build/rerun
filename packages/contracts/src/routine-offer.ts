import { z } from 'zod'

// The offer to turn a coworker's first real mission of a trial into a routine, read in the
// conversation it ran in (RER-1199). Null when that conversation has none waiting.
export const routineOfferReadSchema = z.object({ offer: z.object({ coworkerName: z.string() }).nullable() })
export type RoutineOfferRead = z.infer<typeof routineOfferReadSchema>

// The hub writes the offer a moment after the run ends (its webhook, then the conversation read back
// from the machine): a client waits this long after a turn before asking whether there is one.
export const ROUTINE_OFFER_SETTLE_MS = 5000

export const routineOfferDecisionSchema = z.enum(['create', 'dismiss'])
export type RoutineOfferDecision = z.infer<typeof routineOfferDecisionSchema>

// `timezone` is the phone's: "every morning" is the person's morning.
export const routineOfferDecideRequestSchema = z.object({ decision: routineOfferDecisionSchema, timezone: z.string().min(1).max(64) })

// The slug of the routine made, null when the offer was put away.
export const routineOfferDecidedSchema = z.object({ slug: z.string().nullable() })
