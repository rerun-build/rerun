import { computerHandleOf } from '@rerun/contracts'
import { useMemo } from 'react'

import { readComputers, type ComputerSummary } from '@/api/computers'
import { useAuth } from '@/auth/AuthProvider'
import type { MentionComputer } from '@/components/chat/mentions'
import { useHub } from '@/data/hub-store'

// The computers linked to the workspace, read once for every screen that shows them. `null` until a
// read has answered.
function useComputers(): { computers: ComputerSummary[]; canLink: boolean } | null {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    return useHub(accessToken && workspaceId !== undefined ? `computers:${workspaceId}` : null, () => readComputers({ accessToken: accessToken!, workspaceId: workspaceId! })).value
}

// The computers `#` offers in the composer.
export function useMentionComputers(): MentionComputer[] | null {
    const read = useComputers()
    return useMemo(() => read?.computers.map(({ id, name, handle, status }) => ({ id, name, handle, online: status !== 'offline' })) ?? null, [read])
}

// The computer of this #handle or id, where the caller may open a terminal now.
export function useTerminalComputer(named: string): ComputerSummary | null {
    const handle = computerHandleOf(named)
    return useComputers()?.computers.find(computer => computer.terminal && (computer.id === named || computer.handle === handle)) ?? null
}

// Computers is open to the caller: the settings offer to link one even before the first.
export function useCanLinkComputers(): boolean {
    return useComputers()?.canLink ?? false
}
