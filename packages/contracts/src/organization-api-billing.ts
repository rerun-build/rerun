import { z } from 'zod'

import { AUTO_TOP_UP_MAX_BATCH, AUTO_TOP_UP_MAX_THRESHOLD, WHITE_LABEL_SELF_SERVE_MAX } from './white-label-pricing.js'

// What the organization pays Rerun: how many client workspaces,
// at what price, and the rule that buys more of them by itself.

export const autoTopUpRuleSchema = z.object({
    threshold: z.number().int().min(0).max(AUTO_TOP_UP_MAX_THRESHOLD).describe('Buys as soon as no more than this many workspaces are left.'),
    batch: z.number().int().min(1).max(AUTO_TOP_UP_MAX_BATCH).describe('How many workspaces one purchase adds. The last one is cut down to `max`.'),
    max: z.number().int().min(1).max(WHITE_LABEL_SELF_SERVE_MAX).describe('The total it never goes past.'),
})

const autoTopUpSchema = autoTopUpRuleSchema.extend({
    enabled: z.boolean(),
    pausedAt: z.string().nullable().describe('Since when it buys nothing, after your card was refused. Turn it on again to resume it.'),
})

const cents = z.number().int().describe('US cents.')

const organizationBillingSchema = z.object({
    status: z.enum(['trialing', 'active', 'past_due', 'canceling', 'ended', 'manual']).describe('`manual`: Rerun\'s team bills you by hand, so nothing of this changes through the API.'),
    paidWorkspaces: z.number().int().describe('The client workspaces you pay for: creating past it answers `workspace_limit_reached`. During the free trial, the count its first invoice bills.'),
    activeWorkspaces: z.number().int().describe('The workspaces running now, each on one paid place. An archived one takes none.'),
    scheduled: z.object({ workspaces: z.number().int(), startsAt: z.string() }).nullable().describe('The lower count that starts once the month you paid is over.'),
    workspaceCents: cents.nullable().describe('What each workspace costs a month at this count, in US cents before tax.'),
    monthlyCents: cents.nullable().describe('What you pay a month, Pro apps and larger machines included, in US cents before tax.'),
    periodEnd: z.string().nullable(),
    trialEndsAt: z.string().nullable(),
    autoTopUp: autoTopUpSchema.nullable(),
    maxWorkspaces: z.number().int().describe('The most you can buy without talking to Rerun\'s team.'),
})
export type OrganizationBillingView = z.infer<typeof organizationBillingSchema>
