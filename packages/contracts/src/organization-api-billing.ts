import { z } from 'zod'

import { CURRENCIES } from './currency.js'
import { operation } from './organization-api-schemas.js'
import { AUTO_TOP_UP_MAX_BATCH, AUTO_TOP_UP_MAX_THRESHOLD, WHITE_LABEL_SELF_SERVE_MAX } from './white-label-pricing.js'

// The operations of the organization API on what the organization pays Rerun: how many client workspaces,
// at what price, and the rule that buys more of them by itself. Assembled into `organizationApi`.

export const autoTopUpRuleSchema = z.object({
    threshold: z.number().int().min(0).max(AUTO_TOP_UP_MAX_THRESHOLD).describe('Buys as soon as no more than this many workspaces are left.'),
    batch: z.number().int().min(1).max(AUTO_TOP_UP_MAX_BATCH).describe('How many workspaces one purchase adds. The last one is cut down to `max`.'),
    max: z.number().int().min(1).max(WHITE_LABEL_SELF_SERVE_MAX).describe('The total it never goes past.'),
})

const autoTopUpSchema = autoTopUpRuleSchema.extend({
    enabled: z.boolean(),
    pausedAt: z.string().nullable().describe('Since when it buys nothing, after your card was refused. Turn it on again to resume it.'),
})

const cents = z.number().int()
const currency = z.enum(CURRENCIES).describe('The currency of every amount beside it.')

const organizationBillingSchema = z.object({
    status: z.enum(['not_started', 'trialing', 'active', 'past_due', 'canceling', 'ended', 'manual']).describe('`not_started`: the free trial starts in the console, with the first client. `past_due`: a payment did not go through. `manual`: Rerun\'s team bills you by hand, so nothing of this changes through the API.'),
    paidWorkspaces: z.number().int().describe('The client workspaces you pay for: creating past it answers `workspace_limit_reached`. During the free trial, the count its first invoice bills.'),
    activeWorkspaces: z.number().int().describe('The workspaces running now, each on one paid place. An archived one takes none.'),
    scheduled: z.object({ workspaces: z.number().int(), startsAt: z.string() }).nullable().describe('The lower count that starts once the month you paid is over.'),
    currency: currency.nullable().describe('The currency the organization pays in, and of every amount here.'),
    workspaceCents: cents.nullable().describe('What each workspace costs a month at this count, in cents before tax.'),
    monthlyCents: cents.nullable().describe('What you pay a month, Pro apps and larger machines included, in cents before tax.'),
    periodEnd: z.string().nullable(),
    trialEndsAt: z.string().nullable(),
    autoTopUp: autoTopUpSchema.nullable(),
    maxWorkspaces: z.number().int().describe('The most you can buy without talking to Rerun\'s team.'),
})
export type OrganizationBillingView = z.infer<typeof organizationBillingSchema>

const paidWorkspacesQuoteSchema = z.object({
    workspaces: z.number().int(),
    change: z.enum(['up', 'down', 'same']),
    currency,
    dueNowCents: cents.describe('Charged to your card if you set this count now, prorated and tax included, in cents. 0 for a lower count.'),
    monthlyCents: cents.describe('What you would pay a month, Pro apps and larger machines included, in cents before tax.'),
    startsAt: z.string().nullable().describe('When a lower count starts. Null when the change is immediate.'),
})

const chargedBillingSchema = z.object({
    chargedCents: cents.describe('What your card was charged by this call, in cents of `billing.currency`.'),
    billing: organizationBillingSchema,
})

const paidWorkspaces = z.number().int().min(1).max(1000).describe(`The total number of client workspaces to pay for, from your active ones up to ${WHITE_LABEL_SELF_SERVE_MAX}, not how many to add.`)

export const billingOperations = {
    getBilling: operation({
        method: 'GET',
        path: '/organization/billing',
        access: 'read',
        ownerOnly: true,
        description: 'Read what the organization pays for: its paid client workspaces and how many are used, the lower count that is scheduled, the monthly price, the end of the month paid and the auto top-up. Owner keys only.',
        response: organizationBillingSchema,
    }),
    quotePaidWorkspaces: operation({
        method: 'GET',
        path: '/organization/billing/quote',
        access: 'read',
        ownerOnly: true,
        description: 'Read what another number of paid client workspaces costs, without changing anything: what your card would be charged now and the new monthly price. Owner keys only.',
        query: z.object({ workspaces: z.coerce.number().pipe(paidWorkspaces) }),
        response: paidWorkspacesQuoteSchema,
    }),
    setPaidWorkspaces: operation({
        method: 'PUT',
        path: '/organization/billing/workspaces',
        access: 'write',
        ownerOnly: true,
        description:
            'Set how many client workspaces you pay for, as a total. More of them charge your card at once, prorated; fewer start once the month you paid is over; the number you pay for today cancels a lower one that is scheduled. Sending the same total again charges nothing. Read quotePaidWorkspaces first to know the amount. Refused with `refused` and the reason `organizationTrialRunning` during the free trial (an owner pays in Billing first), `chargeRefused` when the card declines, `organizationSeatsConfirm` when the bank wants a confirmation (buy them in Billing), `organizationSeatsAboveMax` past the maximum, `organizationSeatsBelowActive` under your active workspaces. Owner keys only.',
        body: z.object({ workspaces: paidWorkspaces }),
        response: chargedBillingSchema,
    }),
    setAutoTopUp: operation({
        method: 'PATCH',
        path: '/organization/billing/auto-top-up',
        access: 'write',
        ownerOnly: true,
        description:
            'Turn the auto top-up on or off, or change it: when no more than `threshold` workspaces are left, it buys `batch` more on your card, never past `max` in total. A field left out keeps its value. Turned on with too few workspaces left, it buys the first batch at once and `chargedCents` says for how much. When your card is refused, it pauses until you turn it on again. Refused during the free trial, with the reason `organizationTrialRunning`. Owner keys only.',
        body: autoTopUpRuleSchema.partial().extend({ enabled: z.boolean() }),
        response: chargedBillingSchema,
    }),
}
