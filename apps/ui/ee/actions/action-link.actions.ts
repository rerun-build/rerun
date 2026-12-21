'use server'

import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { runActionLink } from '@/ee/services/billing/action-link.service'
import { failureOf } from '@/lib/i18n/action-error'

const tokenSchema = z.string().min(1).max(512)
const packsSchema = z.number().int().positive().optional()

// The button of a `/go` page. The token is the whole authorization: it is checked again here, and
// the step runs only for the workspace and the person it names. `packs` is the pack a credit link's
// button buys.
export async function runActionLinkAction(token: string, packs?: number): Promise<void> {
    // A self-hosted install sells nothing: its links lead home before anything is read.
    if (!BILLING_ENABLED) redirect('/')
    const parsed = tokenSchema.safeParse(token)
    const parsedPacks = packsSchema.safeParse(packs)
    if (!parsed.success || !parsedPacks.success) redirect('/')
    let target: string
    try {
        target = await runActionLink(parsed.data, parsedPacks.data)
    } catch (err) {
        const failure = failureOf(err)
        if (!failure.code) console.error('[action link] failed', err)
        redirect(`/go/${encodeURIComponent(parsed.data)}?error=${encodeURIComponent(failure.code ?? 'generic')}`)
    }
    redirect(target)
}

