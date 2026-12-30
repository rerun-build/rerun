'use server'

import { FOREMAN_AGENT_ID, type ForemanCheckins, type Proactive } from '@rerun/contracts'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { readCheckinPoints } from '@/lib/foreman/checkin-thread'
import { AppError, failureOf } from '@/lib/i18n/action-error'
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
    } catch (err) {
        // Not theirs to see, or no machine to run them: the card has no such row. Any other failure is said.
        if (err instanceof AppError) return null
        throw err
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

// The points of one of the caller's check-in threads, for the card pinned on top of « Needs you ». None
// when they cannot be read: the card then shows its title alone.
export async function loadCheckinPointsAction(sessionId: string): Promise<string[]> {
    try {
        return await readCheckinPoints(await requireWorkspaceContext(), sessionId)
    } catch (err) {
        console.error('[foreman] failed to read the points of a check-in', err)
        return []
    }
}
