import { mobileApi, type ComputerApprovals, type ComputerApprovalsPatch, type ComputerSummary, type RemoteComputerRule } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export type { ComputerApprovals, ComputerSummary }

// The computers linked to the workspace, empty where Computers is not open yet, and whether the caller
// may link one more, from the desktop app.
export async function readComputers(caller: Caller): Promise<{ computers: ComputerSummary[]; canLink: boolean }> {
    const answer = await hub(mobileApi.listComputers, caller)
    return { computers: answer.computers, canLink: answer.canLink ?? answer.computers.length > 0 }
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
