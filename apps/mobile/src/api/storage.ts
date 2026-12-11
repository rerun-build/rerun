import { mobileApi, type MachineStorageView, type StorageRef } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchMachineStorage(caller: Caller, { fresh = false }: { fresh?: boolean } = {}): Promise<MachineStorageView> {
    return hub(mobileApi.getMachineStorage, { ...caller, query: fresh ? { fresh: '1' } : undefined })
}

export async function freeMachineStorage(caller: Caller, refs: StorageRef[]): Promise<MachineStorageView> {
    return hub(mobileApi.freeMachineStorage, { ...caller, body: { refs } })
}
