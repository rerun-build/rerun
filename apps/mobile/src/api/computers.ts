import { mobileApi, type ComputerApprovals, type ComputerApprovalsPatch, type ComputerSummary, type RemoteComputerRule } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export type { ComputerApprovals, ComputerSummary }

// The computers linked to the workspace, for the `#` menu: empty where Computers is not open yet.
export async function listComputers(caller: Caller): Promise<ComputerSummary[]> {
    return (await hub(mobileApi.listComputers, caller)).computers
}

// "Always allow" on a computer's card, written before the answer goes out.
export async function allowOnComputer(caller: Caller, computerId: string, rule: RemoteComputerRule): Promise<void> {
    await hub(mobileApi.allowOnComputer, { ...caller, params: { id: computerId }, body: rule })
}

export function getComputerApprovals(caller: Caller, computerId: string): Promise<ComputerApprovals> {
    return hub(mobileApi.getComputerApprovals, { ...caller, params: { id: computerId } })
}

export function updateComputerApprovals(caller: Caller, computerId: string, patch: ComputerApprovalsPatch): Promise<ComputerApprovals> {
    return hub(mobileApi.updateComputerApprovals, { ...caller, params: { id: computerId }, body: patch })
}
