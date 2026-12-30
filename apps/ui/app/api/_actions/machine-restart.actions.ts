'use server'

import { machineRestartModeSchema, type MachineRestartMode, type MachineRestartState } from '@rerun/contracts'

import { requirePermission } from '@/app/api/_auth/permissions'
import { startMachineRestart, stopMachineRestart } from '@/app/api/_services/machine-restart.service'
import { AppError, failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'

function refused(what: string, error: unknown): ActionFailure {
    console.error(`[machine] ${what} refused`, error)
    return error instanceof AppError ? failureOf(error) : failure('restartMachineFailed')
}

export async function restartMachineAction(mode: MachineRestartMode): Promise<{ ok: true; state: MachineRestartState } | ActionFailure> {
    try {
        const ctx = await requirePermission('workspace.machine')
        const state = await startMachineRestart(ctx.workspace.id, machineRestartModeSchema.parse(mode))
        return state ? { ok: true, state } : failure('restartMachineFailed')
    } catch (error) {
        return refused('restart', error)
    }
}

export async function cancelMachineRestartAction(): Promise<{ ok: true } | ActionFailure> {
    try {
        const ctx = await requirePermission('workspace.machine')
        await stopMachineRestart(ctx.workspace.id)
        return { ok: true }
    } catch (error) {
        return refused('cancelling a restart', error)
    }
}
