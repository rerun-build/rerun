import { mobileApi, type MachineHealthView, type MachineSaturationView } from '@rerun/contracts'

import { hub } from '@/api/client'

type Caller = { accessToken: string; workspaceId: number }

export async function fetchMachineHealth(caller: Caller): Promise<MachineHealthView> {
    return hub(mobileApi.getMachineHealth, caller)
}

export async function fetchMachineSaturation(caller: Caller): Promise<MachineSaturationView> {
    return hub(mobileApi.getMachineSaturation, caller)
}
