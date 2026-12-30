import 'server-only'
import type { MachineRestartMode, MachineRestartState } from '@rerun/contracts'

import { createServiceRoleClient } from '@/supabase/serviceRole'
import { cancelMachineRestart, requestMachineRestart } from '@rerun/cloud/engines'
import { forgetEngineReading } from './gateway.service'
import { assertMachineIdle } from './workspace-deletion.service'

// Null when the machine cannot restart right now: it is away already, or being backed up or updated.
export async function startMachineRestart(workspaceId: number, mode: MachineRestartMode): Promise<MachineRestartState | null> {
    await assertMachineIdle(createServiceRoleClient(), workspaceId)
    const state = await requestMachineRestart(workspaceId, mode)
    await forgetEngineReading(workspaceId)
    return state
}

export async function stopMachineRestart(workspaceId: number): Promise<void> {
    await cancelMachineRestart(workspaceId)
    await forgetEngineReading(workspaceId)
}
