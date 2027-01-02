import type { ComputerAdmin, RemoteCapability, RemoteComputerSettings, RemoteFacts, RemoteOs } from '@rerun/contracts'

export type ComputerStatus = 'online' | 'busy' | 'paused' | 'offline'

// One computer of the workspace as the screens show it: what the hub knows, and what its box says now.
export type ComputerItem = {
    id: string
    name: string
    handle: string
    os: RemoteOs
    arch: string
    hostname: string
    appVersion: string
    linkedBy: { id: string; name: string } | null
    linkedAt: string
    lastSeenAt: string | null
    status: ComputerStatus
    capabilities: RemoteCapability[]
    facts: RemoteFacts | null
    settings: RemoteComputerSettings | null
    runningJobs: number
    // Left out by a computer that cannot be steered from elsewhere (an older app, Windows).
    admin?: ComputerAdmin
    // An admin, or the person who linked it.
    canManage: boolean
}

type ComputersEngineState = 'ok' | 'unreachable' | 'needs-update' | 'none'

// `machineTerminal`: the caller may open a terminal on the machine of the workspace itself.
export type ComputersList = { computers: ComputerItem[]; engine: ComputersEngineState; machineTerminal?: boolean }

// `manageable`: whether the caller may let its messages start a coworker.
type LinkedMac = { id: string; name: string; manageable: boolean }
// `open` is false for someone who may not use the computers, who then learns nothing of them.
export type LinkedMacs = { open: boolean; macs: LinkedMac[]; engineTooOld: boolean }
