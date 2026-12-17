'use server'

import { refuseManagedWorkspace } from '@/app/api/_auth/managed-workspace'
import { requirePermission } from '@/app/api/_auth/permissions'
import { refuseWithoutBilling } from '@/ee/lib/billing/selling'
import { claimMoreTime, readMoreTimeOffer, type MoreTimeOffer } from '@/ee/services/billing/more-time.service'
import { failureOf, type ActionFailure } from '@/lib/i18n/action-error'

// Quiet on any failure: a banner that does not show is the right answer to a read that did not work.
export async function readMoreTimeOfferAction(): Promise<MoreTimeOffer> {
    try {
        refuseWithoutBilling()
        const ctx = await requirePermission('workspace.billing', 'adminOnlyBilling')
        refuseManagedWorkspace(ctx.workspace)
        return await readMoreTimeOffer(ctx.workspace.id, ctx.userId)
    } catch {
        return { offered: false }
    }
}

export async function claimMoreTimeAction(): Promise<{ ok: true; endsAt: string } | ActionFailure> {
    try {
        refuseWithoutBilling()
        const ctx = await requirePermission('workspace.billing', 'adminOnlyBilling')
        refuseManagedWorkspace(ctx.workspace)
        return { ok: true, ...(await claimMoreTime(ctx.workspace.id, ctx.userId)) }
    } catch (err) {
        return failureOf(err, 'applyOfferFailed')
    }
}
