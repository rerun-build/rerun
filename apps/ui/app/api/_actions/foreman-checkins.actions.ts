'use server'

import { FOREMAN_AGENT_ID, type ForemanCheckins, type Proactive } from '@rerun/contracts'

import { requirePermission } from '@/app/api/_auth/permissions'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { failureOf } from '@/lib/i18n/action-error'
import { clearForemanCheckins, getForemanCheckins, patchAgent, runForemanCheckin, supportsForemanCheckins, supportsForemanCheckinsClear } from '@/lib/engine/client'
import type { ActionResult } from './space.actions'

export type LoadedForemanCheckins = ForemanCheckins & { canClear: boolean }

// The check-ins of the Chief of Staff, as its card shows them to whoever configures it. Null on a box that has
// none yet, or none to reach: the section stays out of the card.
export async function loadForemanCheckinsAction(): Promise<LoadedForemanCheckins | null> {
    try {
        const ctx = await requirePermission('chiefOfStaff.configure')
        const conn = await getWorkspaceConnection(ctx.workspace.id)
        if (!(await supportsForemanCheckins(conn))) return null
        const [checkins, canClear] = await Promise.all([getForemanCheckins(conn), supportsForemanCheckinsClear(conn)])
        return { ...checkins, canClear }
    } catch {
        return null
    }
}

export async function updateForemanCheckinsAction(proactive: Proactive): Promise<ActionResult<{ proactive: Proactive }>> {
    try {
        const ctx = await requirePermission('chiefOfStaff.configure')
        const detail = await patchAgent(await getWorkspaceConnection(ctx.workspace.id), FOREMAN_AGENT_ID, { proactive })
        return { ok: true, proactive: detail.config.proactive }
    } catch (err) {
        return failureOf(err, 'saveCheckinsFailed')
    }
}

export async function runForemanCheckinAction(): Promise<ActionResult> {
    try {
        const ctx = await requirePermission('chiefOfStaff.configure')
        await runForemanCheckin(await getWorkspaceConnection(ctx.workspace.id))
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'runCheckinFailed')
    }
}

export async function clearForemanCheckinsAction(): Promise<ActionResult> {
    try {
        const ctx = await requirePermission('chiefOfStaff.configure')
        await clearForemanCheckins(await getWorkspaceConnection(ctx.workspace.id))
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'clearCheckinsFailed')
    }
}
