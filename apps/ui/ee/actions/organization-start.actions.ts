'use server'

import { CURRENCIES } from '@rerun/contracts'
import { isStableLocale } from '@rerun/i18n'
import { z } from 'zod'

import { ORGANIZATION_KINDS, ORGANIZATION_SOURCES, SOURCE_DETAIL_MAX } from '@/ee/lib/organizations/signup-answers'
import { newClientSchema, type CreatedClient, type NewClient } from '@/ee/lib/organizations/new-client'
import { createClient, createPlanCheckout, createWaitingClient, readWaitingClient, type OrganizationCheckoutSession } from '@/ee/services/organization-activation.service'
import { requireActiveOrganization, type OrganizationContext } from '@/ee/services/organization-context.service'
import { MAX_CREDITS_PER_MOVEMENT } from '@/ee/services/organization-credit.service'
import { openOrganization, skipDomainStep } from '@/ee/services/organization-opening.service'
import { acceptOrganizationTerms, readOrganizationCheckout, resizeOrganizationCheckout, type CheckoutReturn } from '@/ee/services/organization-signup.service'
import { reportRequestConversion } from '@/lib/ads/server-conversions'
import { AppError, type ActionFailure, type ErrorCode } from '@/lib/i18n/action-error'
import { requestLocale } from '@/lib/i18n/request-locale'
import { readWorkspaceLogo } from '@/lib/workspace/read-logo'
import { refused } from './console-refusal'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const sessionIdSchema = z.string().min(3).max(200)
const answersSchema = z.object({
    name: z.string().max(200),
    kind: z.enum(ORGANIZATION_KINDS),
    source: z.enum(ORGANIZATION_SOURCES).nullable(),
    sourceDetail: z.string().max(SOURCE_DETAIL_MAX).nullable(),
})
const workspacesSchema = z.number().int().min(1).max(1000)
const planSchema = z.object({ workspaces: z.coerce.number().pipe(workspacesSchema), trial: z.enum(['true', 'false']).transform(value => value === 'true'), currency: z.enum(CURRENCIES) })
const startingCreditSchema = z.object({ credits: z.coerce.number().int().min(1).max(MAX_CREDITS_PER_MOVEMENT), requestId: z.guid() })

async function attempt<T extends object>(work: () => Promise<T>, fallback: ErrorCode = 'generic'): Promise<Result<T>> {
    try {
        return { ok: true, ...(await work()) }
    } catch (err) {
        return refused(err, fallback)
    }
}

// --- The organization, without a card --------------------------------------------------------------

export async function openOrganizationAction(answers: z.input<typeof answersSchema>): Promise<Result<{ organizationId: string; created: boolean }>> {
    return attempt(() => openOrganization(answersSchema.parse(answers)))
}

export async function skipDomainStepAction(): Promise<Result> {
    return attempt(async () => {
        await skipDomainStep(await requireActiveOrganization('owner'))
        return {}
    })
}

// --- Its first client, which starts the plan ------------------------------------------------------

// `client` in JSON, and its logo as the workspace forms send it. `keepLogo`: the one already hosted for
// the client that waits.
async function clientOf(ctx: OrganizationContext, form: FormData): Promise<NewClient> {
    const typed = newClientSchema.omit({ iconUrl: true, locale: true }).parse(JSON.parse(z.string().max(20_000).parse(form.get('client'))))
    const logo = await readWorkspaceLogo(form, `organization-${ctx.organization.id}`)
    if (!logo.ok) throw logo.code ? new AppError(logo.code, logo.params) : new Error(logo.error)
    const kept = form.get('keepLogo') === 'true' ? (await readWaitingClient(ctx.supabase, ctx.organization.id))?.client.iconUrl : null
    const locale = await requestLocale()
    return { ...typed, iconUrl: logo.iconUrl ?? kept ?? null, locale: isStableLocale(locale) ? locale : null }
}

export async function startPlanCheckoutAction(formData: FormData): Promise<Result<OrganizationCheckoutSession>> {
    return attempt(async () => {
        const form = z.instanceof(FormData).parse(formData)
        const plan = planSchema.parse({ workspaces: form.get('workspaces'), trial: form.get('trial'), currency: form.get('currency') })
        const ctx = await requireActiveOrganization('owner')
        const session = await createPlanCheckout(ctx, { ...plan, client: await clientOf(ctx, form) })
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

export async function resizeOrganizationCheckoutAction(sessionId: string, workspaces: number): Promise<Result> {
    return attempt(async () => {
        await resizeOrganizationCheckout(sessionIdSchema.parse(sessionId), workspacesSchema.parse(workspaces))
        return {}
    })
}

export async function readOrganizationCheckoutAction(sessionId: string): Promise<Result<CheckoutReturn>> {
    return attempt(() => readOrganizationCheckout(sessionIdSchema.parse(sessionId)))
}

// The plan started and its first client could not be made: asked again, it is made once.
export async function createWaitingClientAction(): Promise<Result<{ client: CreatedClient | null }>> {
    return attempt(async () => {
        const client = await createWaitingClient(await requireActiveOrganization())
        return { client: client === 'pending' ? null : client }
    }, 'createWorkspaceFailed')
}

export async function createClientAction(formData: FormData): Promise<Result<{ client: CreatedClient }>> {
    return attempt(async () => {
        const form = z.instanceof(FormData).parse(formData)
        const starting = form.get('credits') === null ? null : startingCreditSchema.parse({ credits: form.get('credits'), requestId: form.get('requestId') })
        const ctx = await requireActiveOrganization()
        const client = await clientOf(ctx, form)
        if (client.aiProfileId && ctx.role !== 'owner') throw new AppError('organizationOwnerOnly')
        return { client: await createClient(ctx, client, starting) }
    }, 'createWorkspaceFailed')
}
