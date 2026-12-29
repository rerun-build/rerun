'use server'

import { requirePermission } from '@/app/api/_auth/permissions'
import { startMachineUpdate } from '@/app/api/_services/gateway.service'
import { AppError, failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'

// Restarts the workspace's machine on the latest engine: the screen asked first, runs in progress stop.
export async function updateMachineAction(): Promise<{ ok: true } | ActionFailure> {
    try {
        const ctx = await requirePermission('workspace.machine')
        return (await startMachineUpdate(ctx.workspace.id)) ? { ok: true } : failure('updateMachineFailed')
    } catch (error) {
        console.error('[machine] update refused', error)
        return error instanceof AppError ? failureOf(error) : failure('updateMachineFailed')
    }
}
