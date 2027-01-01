'use server'

import { z } from 'zod'

import { requireActiveOrganization } from '@/ee/services/organization-context.service'
import { createOrganizationWebhook, deleteOrganizationWebhook } from '@/ee/services/organization-webhooks.service'
import type { ActionFailure } from '@/lib/i18n/action-error'

import { refused } from './console-refusal'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const newWebhookSchema = z.object({ name: z.string().max(1_000), url: z.string().max(4_000), events: z.array(z.string().max(100)).max(100) })

// The signing secret comes back here once, and is never read again.
export async function createOrganizationWebhookAction(input: { name: string; url: string; events: string[] }): Promise<Result<{ secret: string }>> {
    try {
        const ctx = await requireActiveOrganization('owner')
        const { secret } = await createOrganizationWebhook(ctx, newWebhookSchema.parse(input))
        return { ok: true, secret }
    } catch (err) {
        return refused(err)
    }
}

export async function deleteOrganizationWebhookAction(webhookId: string): Promise<Result> {
    try {
        const ctx = await requireActiveOrganization('owner')
        await deleteOrganizationWebhook(ctx, z.guid().parse(webhookId))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}
