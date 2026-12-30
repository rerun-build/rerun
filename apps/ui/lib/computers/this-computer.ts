import type { DesktopRemoteComputerState, DesktopRemoteLink } from '@rerun/contracts'

export const activeLinks = (state: DesktopRemoteComputerState): DesktopRemoteLink[] => state.links.filter(link => link.status !== 'revoked')

// The link of this computer to the workspace open in the app: one per workspace at most.
export function linkHere(state: DesktopRemoteComputerState | null, workspaceId: number | undefined): DesktopRemoteLink | null {
    return (state && activeLinks(state).find(link => link.workspaceId === workspaceId)) ?? null
}

export function linkedAnywhere(state: DesktopRemoteComputerState): boolean {
    return activeLinks(state).length > 0
}
