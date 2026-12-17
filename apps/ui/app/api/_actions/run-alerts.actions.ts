'use server'

import { requireWorkspaceContext, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { estimateRunAlert, firedThisWeek, readRunAlerts, stopAlertEmails, writeRunAlerts, type AlertOwner } from '@/app/api/_services/run-alert-settings.service'
import { verifyUnsubscribeToken } from '@/lib/email/unsubscribeToken'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { failure, failureOf } from '@/lib/i18n/action-error'
import { runAlertSchema, runAlertsSchema, type RunAlert } from '@/lib/notifications/run-alerts'

import type { ActionResult } from './space.actions'

// Always the person signed in, in the workspace they are in: anyone keeps their own alerts, admin or
// not, and reads nobody else's.
const ownerOf = (ctx: WorkspaceContext): AlertOwner => ({ workspaceId: ctx.workspace.id, userId: ctx.userId, role: ctx.role, roleId: ctx.roleId, boxScope: ctx.boxScope, organizationStaff: ctx.organizationStaff })

export type RunAlertsState = { alerts: RunAlert[]; fired: Record<string, number> }

export async function loadRunAlertsAction(): Promise<ActionResult<RunAlertsState>> {
    try {
        const ctx = await requireWorkspaceContext()
        const owner = ownerOf(ctx)
        const [alerts, fired] = await Promise.all([readRunAlerts(ctx.supabase, owner), firedThisWeek(ctx.supabase, owner)])
        return { ok: true, alerts, fired }
    } catch (err) {
        return failureOf(err, 'loadRunAlertsFailed')
    }
}

export async function saveRunAlertsAction(alerts: RunAlert[]): Promise<ActionResult> {
    const parsed = runAlertsSchema.safeParse(alerts)
    if (!parsed.success) return failure('saveRunAlertsFailed')
    try {
        const ctx = await requireWorkspaceContext()
        await writeRunAlerts(ctx.supabase, ownerOf(ctx), parsed.data)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'saveRunAlertsFailed')
    }
}

// Null when it cannot be counted: the line stays out of the page rather than say something wrong.
export async function estimateRunAlertAction(alert: RunAlert): Promise<{ count: number } | null> {
    const parsed = runAlertSchema.safeParse(alert)
    if (!parsed.success) return null
    try {
        const ctx = await requireWorkspaceContext()
        const count = await estimateRunAlert(ctx.supabase, ownerOf(ctx), parsed.data)
        return count === null ? null : { count }
    } catch (err) {
        console.error('[run-alert] failed to estimate an alert', err)
        return null
    }
}

// The button of the unsubscribe page an alert's email links to. Authenticated by the signed token
// (never the session), so it works for a recipient who is signed out.
export async function stopAlertEmailsByTokenAction(token: string): Promise<ActionResult> {
    const target = verifyUnsubscribeToken(token)
    if (!target || target.scope !== 'alerts') return failure('linkInvalidOrExpired')
    try {
        await stopAlertEmails(createServiceRoleClient(), target.userId)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'saveRunAlertsFailed')
    }
}
