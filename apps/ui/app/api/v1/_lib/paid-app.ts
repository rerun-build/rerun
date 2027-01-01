import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { AppActionError } from '@/app/api/_services/apps.service'
import { assertPaidAppOffered } from '@/app/api/_services/paid-app-view.service'
import { ApiError } from '@/app/api/v1/_lib/api-route'
import { isAppSlug, type AppSlug } from '@/lib/apps/types'
import { refusal } from '@/lib/i18n/action-error'
import { z } from 'zod'

// The paid app a path names, open on this server; any other reads as missing. `only` narrows it to the
// apps a step exists for (a sign-in for the apps signed in at Linkup, routing for WhatsApp, Slack's own).
export async function paidAppOf<S extends AppSlug>(params: { app: string }, only: (slug: AppSlug) => slug is S): Promise<S>
export async function paidAppOf(params: { app: string }, only?: (slug: AppSlug) => boolean): Promise<AppSlug>
export async function paidAppOf(params: { app: string }, only?: (slug: AppSlug) => boolean): Promise<AppSlug> {
    const slug = params.app
    if (!isAppSlug(slug) || (only && !only(slug))) throw new ApiError(404, refusal('notFound'))
    await assertPaidAppOffered(slug)
    return slug
}

// An account, a route or a coworker of the path, as the database names them.
export const rowId = (value: string): string => z.uuid().parse(value)

// A coworker by its row, or the Chief of Staff by its address.
export const agentRef = (value: string): string => (value === FOREMAN_AGENT_ID ? value : rowId(value))

export const isWhatsapp = (slug: AppSlug) => slug === 'whatsapp'
export const isSlack = (slug: AppSlug) => slug === 'slack'
export const isTeams = (slug: AppSlug) => slug === 'teams'
export const isTelegram = (slug: AppSlug) => slug === 'telegram'

// A refusal of a paid app keeps the reason the app acts on (buy a slot, back to the accounts) beside the
// sentence it reads out.
export async function withPaidAppRefusal<T>(step: () => Promise<T>): Promise<T | Response> {
    try {
        return await step()
    } catch (err) {
        if (!(err instanceof AppActionError)) throw err
        return Response.json({ error: err.message, code: err.code, ...(err.params ? { params: err.params } : {}), reason: err.reason }, { status: 422 })
    }
}
