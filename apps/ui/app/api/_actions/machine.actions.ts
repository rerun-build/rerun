'use server'

import { diskAlertLevel, type DiskAlertLevel, type MachineReading, type MachineSaturationRecap } from '@rerun/contracts'
import { readMachine } from '@rerun/cloud/engines'
import { AuthorizationError, contextPermissions, requireWorkspaceContext, UnauthenticatedError } from '@/app/api/_auth/ownership'
import { readMachineSaturationView } from '@/app/api/_services/machine-saturation.service'
import { isStoragePackOffered } from '@/ee/lib/billing/plans'

export type MachineDiskAlert = { level: DiskAlertLevel; usedGib: number; diskGib: number; canAddStorage: boolean }

// What the banner of the app says about the disk of the workspace's machine: nothing below the first
// threshold, nor for a machine that has not reported its disk yet, nor on a self-hosted install
// (readMachine has no reading there). Only a role that pays, on a plan that sells storage, is offered more.
export async function getMachineDiskAlertAction(): Promise<MachineDiskAlert | null> {
    try {
        const ctx = await requireWorkspaceContext()
        const { workspace } = ctx
        const machine = await readMachine(workspace.id)
        if (!machine || machine.usedDiskGib === null) return null
        const level = diskAlertLevel(machine.usedDiskGib, machine.diskGib)
        if (!level) return null
        return { level, usedGib: machine.usedDiskGib, diskGib: machine.diskGib, canAddStorage: contextPermissions(ctx).has('workspace.billing') && isStoragePackOffered(workspace) }
    } catch (error) {
        if (!(error instanceof UnauthenticatedError) && !(error instanceof AuthorizationError)) console.error('[machine-disk]', error)
        return null
    }
}

// The size of the workspace's machine and how full it is, for its line in the workspace menu. None on a
// self-hosted install, which sells no sizes, nor before the machine has a box.
export async function getWorkspaceMachineAction(): Promise<MachineReading | null> {
    try {
        const { workspace } = await requireWorkspaceContext()
        return await readMachine(workspace.id)
    } catch (error) {
        if (!(error instanceof UnauthenticatedError) && !(error instanceof AuthorizationError)) console.error('[machine-reading]', error)
        return null
    }
}

// The reminder of the app when the machine was saturated long enough over the last 24 hours.
export async function getMachineSaturationRecapAction(): Promise<MachineSaturationRecap | null> {
    try {
        return (await readMachineSaturationView(await requireWorkspaceContext())).recap
    } catch (error) {
        if (!(error instanceof UnauthenticatedError) && !(error instanceof AuthorizationError)) console.error('[machine-saturation]', error)
        return null
    }
}
