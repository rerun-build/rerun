'use server'

import { freeMachineStorageRequestSchema, type MachineStorageView, type StorageRef } from '@rerun/contracts'

import { requireAdminContext, requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { freeMachineStorage, readMachineStorageView } from '@/app/api/_services/machine-storage.service'

// The Storage page of Settings: every member reads it, `fresh` measures again.
export async function readMachineStorageAction(fresh = false): Promise<MachineStorageView> {
    return readMachineStorageView(await requireWorkspaceContext(), { fresh })
}

// Only an admin deletes a file or empties a cache: nothing of it comes back.
export async function freeMachineStorageAction(refs: StorageRef[]): Promise<MachineStorageView> {
    const ctx = await requireAdminContext()
    return freeMachineStorage(ctx, freeMachineStorageRequestSchema.parse({ refs }).refs)
}
