import { z } from 'zod'

// Refer a friend: a friend's first Pro payment gives both a month, the referrer at most `cap` of them.
export const REFERRAL_STATUSES = ['subscribed', 'trial', 'signed_up', 'canceled'] as const
export const referralStatusSchema = z.enum(REFERRAL_STATUSES)

export const referralFriendSchema = z.object({
    id: z.string(),
    name: z.string().nullable(),
    email: z.string().nullable(),
    status: referralStatusSchema,
})

// GET /api/v1/referral: the caller's link, split so the app can draw the host apart from the code,
// the months earned and the friends shown by name (the others only counted). 404 when the workspace
// cannot refer (an install that sells nothing, a white label, a managed workspace, no paid plan).
export const referralViewSchema = z.object({
    link: z.string(),
    host: z.string(),
    code: z.string(),
    monthsEarned: z.number().int(),
    cap: z.number().int(),
    milestones: z.array(z.number().int()),
    friends: z.array(referralFriendSchema),
    moreFriends: z.number().int(),
})
export type ReferralView = z.infer<typeof referralViewSchema>
