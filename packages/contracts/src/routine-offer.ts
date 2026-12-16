import { z } from 'zod'

// The offer to turn a coworker's first real mission of a trial into a routine, read in the
// conversation it ran in (RER-1199). Null when that conversation has none waiting.
export const routineOfferReadSchema = z.object({ offer: z.object({ request: z.string(), coworkerName: z.string() }).nullable() })
export type RoutineOfferRead = z.infer<typeof routineOfferReadSchema>

export const routineOfferDecisionSchema = z.enum(['create', 'dismiss'])
export type RoutineOfferDecision = z.infer<typeof routineOfferDecisionSchema>

// `timezone` is the phone's: "every morning" is the person's morning.
export const routineOfferDecideRequestSchema = z.object({ decision: routineOfferDecisionSchema, timezone: z.string().min(1).max(64) })

// The slug of the routine made, null when the offer was put away.
export const routineOfferDecidedSchema = z.object({ slug: z.string().nullable() })
