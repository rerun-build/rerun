import { mobileApi, type MachineHealthView, type MachineRestartMode, type MachineSaturationView } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchMachineHealth(caller: Caller): Promise<MachineHealthView> {
    return hub(mobileApi.getMachineHealth, caller)
}

// Restarts the machine on the latest engine: the runs in progress stop.
export async function updateMachine(caller: Caller): Promise<void> {
    await hub(mobileApi.updateMachine, caller)
}

export async function restartMachine(caller: Caller, mode: MachineRestartMode): Promise<void> {
    await hub(mobileApi.restartMachine, { ...caller, body: { mode } })
}

export async function cancelMachineRestart(caller: Caller): Promise<void> {
    await hub(mobileApi.cancelMachineRestart, caller)
}

export async function fetchMachineSaturation(caller: Caller): Promise<MachineSaturationView> {
    return hub(mobileApi.getMachineSaturation, caller)
}
