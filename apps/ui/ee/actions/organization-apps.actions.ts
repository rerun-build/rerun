'use server'

import { BILLING_INTERVALS, CURRENCIES, WHITE_LABEL_APPS_PACKS, type Currency } from '@rerun/contracts'
import { z } from 'zod'

import type { AppsState } from '@/ee/components/organization/apps/types'
import { createAppsPackCheckout, loadOrganizationApps, requestAppsPack } from '@/ee/services/organization-apps.service'
import { requireActiveOrganization, requireOrganizationContext } from '@/ee/services/organization-context.service'
import { AppError, failure, type ActionFailure } from '@/lib/i18n/action-error'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const packSchema = z.enum(WHITE_LABEL_APPS_PACKS)
const intervalSchema = z.enum(BILLING_INTERVALS)

// What an agency reads is one of ours: a Stripe or a database error stays in the logs.
async function attempt<T extends object>(work: () => Promise<T>): Promise<Result<T>> {
    try {
        return { ok: true, ...(await work()) }
    } catch (err) {
        if (err instanceof AppError) return failure(err.code, err.params)
        if (err instanceof z.ZodError) return failure('invalidRequest')
        console.error('[organizations] apps action failed', err)
        return failure('generic')
    }
}

export async function loadOrganizationAppsAction(): Promise<Result<{ apps: AppsState }>> {
    return attempt(async () => ({ apps: await loadOrganizationApps(await requireOrganizationContext()) }))
}

export async function buyAppsPackAction(pack: string, interval: string, currency: Currency): Promise<Result<{ url: string }>> {
    return attempt(async () => createAppsPackCheckout(await requireActiveOrganization('owner'), packSchema.parse(pack), intervalSchema.parse(interval), z.enum(CURRENCIES).parse(currency)))
}

export async function requestAppsPackAction(pack: string, interval: string): Promise<Result> {
    return attempt(async () => {
        await requestAppsPack(await requireActiveOrganization('owner'), packSchema.parse(pack), intervalSchema.parse(interval))
        return {}
    })
}
