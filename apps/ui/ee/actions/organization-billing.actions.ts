'use server'

import { autoTopUpRuleSchema, CURRENCIES, MACHINE_SIZES, type Currency, type MachineSize } from '@rerun/contracts'
import { z } from 'zod'

import type { AutoTopUpChange } from '@/ee/lib/billing/auto-top-up'
import { saveAutoTopUp } from '@/ee/services/organization-auto-top-up.service'
import {
    abandonOrganizationSeatsChange,
    changeOrganizationCurrency,
    changeOrganizationSeats,
    createOrganizationPortalUrl,
    createOrganizationRenewalCheckout,
    keepOrganizationSeats,
    keepOrganizationSubscription,
    loadOrganizationBilling,
    quoteOrganizationSeats,
    type OrganizationBilling,
    type SeatsChange,
} from '@/ee/services/organization-billing.service'
import { requireActiveOrganization, requireOrganizationContext } from '@/ee/services/organization-context.service'
import { resizeOrganizationWorkspace } from '@/ee/services/organization-machines.service'
import type { SeatsQuote } from '@/ee/services/organization-seats.service'
import { acceptOrganizationTerms, createOrganizationCheckout, readOrganizationCheckout, type CheckoutReturn, type OrganizationCheckoutSession } from '@/ee/services/organization-signup.service'
import { reportRequestConversion } from '@/lib/ads/server-conversions'
import { AppError, failure, type ActionFailure, type ErrorCode } from '@/lib/i18n/action-error'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const seatsSchema = z.number().int().min(1).max(1000)
const autoTopUpChangeSchema = autoTopUpRuleSchema.extend({ enabled: z.boolean() })
const sessionIdSchema = z.string().min(3).max(200)
const workspaceIdSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const startSchema = z.object({
    name: z.string().max(200),
    workspaces: z.coerce.number().pipe(seatsSchema),
    trial: z.enum(['true', 'false']).transform(value => value === 'true'),
    color: z.string().max(20).nullable(),
    icon: z.instanceof(File).nullable(),
    currency: z.enum(CURRENCIES),
})

// What an agency reads is one of ours: a Stripe or a database error stays in the logs.
async function attempt<T extends object>(work: () => Promise<T>, fallback: ErrorCode = 'generic'): Promise<Result<T>> {
    try {
        return { ok: true, ...(await work()) }
    } catch (err) {
        if (err instanceof AppError) return failure(err.code, err.params)
        if (err instanceof z.ZodError) return failure('invalidRequest')
        console.error('[organizations] billing action failed', err)
        return failure(fallback)
    }
}

// --- Signing up -----------------------------------------------------------------------------------

// name, workspaces, trial, currency, and the look picked before paying: color, and `icon` when one was given.
export async function startOrganizationAction(formData: FormData): Promise<Result<OrganizationCheckoutSession>> {
    return attempt(async () => {
        const form = z.instanceof(FormData).parse(formData)
        const field = (key: string) => form.get(key)
        const session = await createOrganizationCheckout(startSchema.parse({ name: field('name'), workspaces: field('workspaces'), trial: field('trial'), color: field('color') || null, icon: field('icon') || null, currency: field('currency') }))
        await reportRequestConversion(session.adConversion)
        return session
    })
}

export async function acceptOrganizationTermsAction(sessionId: string): Promise<Result> {
    return attempt(async () => {
        await acceptOrganizationTerms(sessionIdSchema.parse(sessionId))
        return {}
    })
}

export async function readOrganizationCheckoutAction(sessionId: string): Promise<Result<CheckoutReturn>> {
    return attempt(() => readOrganizationCheckout(sessionIdSchema.parse(sessionId)))
}

// --- The console's Billing ------------------------------------------------------------------------

export async function loadOrganizationBillingAction(): Promise<Result<{ billing: OrganizationBilling }>> {
    return attempt(async () => ({ billing: await loadOrganizationBilling(await requireOrganizationContext('owner')) }))
}

export async function quoteOrganizationSeatsAction(seats: number): Promise<Result<{ quote: SeatsQuote }>> {
    return attempt(async () => ({ quote: await quoteOrganizationSeats(await requireActiveOrganization('owner'), seatsSchema.parse(seats)) }))
}

export async function changeOrganizationSeatsAction(seats: number): Promise<Result<SeatsChange>> {
    return attempt(async () => changeOrganizationSeats(await requireActiveOrganization('owner'), seatsSchema.parse(seats)))
}

// The bank did not confirm the raise: nothing was charged, and the next try is free to start.
export async function abandonOrganizationSeatsAction(): Promise<Result> {
    return attempt(async () => {
        await abandonOrganizationSeatsChange(await requireActiveOrganization('owner'))
        return {}
    })
}

export async function keepOrganizationSeatsAction(): Promise<Result> {
    return attempt(async () => {
        await keepOrganizationSeats(await requireActiveOrganization('owner'))
        return {}
    })
}

export async function saveAutoTopUpAction(change: AutoTopUpChange): Promise<Result> {
    return attempt(async () => {
        const { supabase, organization } = await requireActiveOrganization('owner')
        await saveAutoTopUp(supabase, organization.id, autoTopUpChangeSchema.parse(change))
        return {}
    })
}

// The card and the invoices stay reachable while the organization is suspended: that is how it pays.
export async function openOrganizationPortalAction(): Promise<Result<{ url: string }>> {
    return attempt(async () => ({ url: await createOrganizationPortalUrl(await requireOrganizationContext('owner')) }))
}

export async function keepOrganizationSubscriptionAction(): Promise<Result> {
    return attempt(async () => {
        await keepOrganizationSubscription(await requireActiveOrganization('owner'))
        return {}
    })
}

export async function renewOrganizationAction(workspaces: number, currency: Currency): Promise<Result<{ url: string }>> {
    return attempt(async () => createOrganizationRenewalCheckout(await requireOrganizationContext('owner'), seatsSchema.parse(workspaces), z.enum(CURRENCIES).parse(currency)))
}

export async function changeOrganizationCurrencyAction(currency: Currency): Promise<Result> {
    return attempt(async () => {
        await changeOrganizationCurrency(await requireActiveOrganization('owner'), z.enum(CURRENCIES).parse(currency))
        return {}
    }, 'currencyChangeFailed')
}

// --- The size of a client's machine ---------------------------------------------------------------

// A larger machine is billed to the organization: owners only. `requestId` is minted once per click, so a
// retry of the same click charges once. `endTrial`: the agency confirmed that it ends its free trial.
export async function resizeOrganizationWorkspaceAction(workspaceId: number, size: MachineSize, requestId: string, endTrial = false): Promise<Result> {
    return attempt(async () => {
        await resizeOrganizationWorkspace(await requireActiveOrganization('owner'), workspaceIdSchema.parse(workspaceId), z.enum(MACHINE_SIZES).parse(size), z.guid().parse(requestId), { endTrial: z.boolean().parse(endTrial) })
        return {}
    }, 'resizeMachineFailed')
}
