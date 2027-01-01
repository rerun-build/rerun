'use server'

import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { actionLinkPath } from '@/ee/lib/billing/action-link'
import { LIFECYCLE_SEQUENCE_KEYS } from '@/ee/lib/lifecycle/sequences'
import { runActionLink } from '@/ee/services/billing/action-link.service'
import { failureOf } from '@/lib/i18n/action-error'

const tokenSchema = z.string().min(1).max(512)
const packsSchema = z.number().int().positive().optional()
// Read off the URL, for the analytics alone: a value we never sent is dropped, never a refusal.
const sequenceSchema = z.enum(LIFECYCLE_SEQUENCE_KEYS).optional().catch(undefined)

// The button of a `/go` page. The token is the whole authorization: it is checked again here, and
// the step runs only for the workspace and the person it names. `packs` is the pack a credit link's
// button buys, `em` the email the link came from.
export async function runActionLinkAction(token: string, packs?: number, em?: string): Promise<void> {
    // A self-hosted install sells nothing: its links lead home before anything is read.
    if (!BILLING_ENABLED) redirect('/')
    const parsed = tokenSchema.safeParse(token)
    const parsedPacks = packsSchema.safeParse(packs)
    if (!parsed.success || !parsedPacks.success) redirect('/')
    const sequence = sequenceSchema.parse(em)
    let target: string
    try {
        target = await runActionLink(parsed.data, parsedPacks.data, sequence)
    } catch (err) {
        const failure = failureOf(err)
        if (!failure.code) console.error('[action link] failed', err)
        redirect(actionLinkPath(parsed.data, { em: sequence, error: failure.code ?? 'generic' }))
    }
    redirect(target)
}

