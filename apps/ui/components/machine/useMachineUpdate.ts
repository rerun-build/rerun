'use client'

import type { MachineUpdateState } from '@rerun/contracts'
import { useState } from 'react'

import { useMachineAway } from '@/components/machine/useMachineTransition'
import { useCan } from '@/hooks/useCan'
import { readLocalValue, setLocalValue } from '@/lib/local-flag'
import { useMachineHealthStore } from '@/stores/machine-health.store'
import { useSession } from '@/supabase/session/SessionProvider'

// The update this person may start on the workspace's machine, null for whoever cannot, on the latest
// engine, and while the machine is away: its own state then says what it is going through.
export function useMachineUpdate(): MachineUpdateState | null {
    const update = useMachineHealthStore(s => s.update?.state ?? null)
    const canUpdate = useCan('workspace.machine')
    const away = useMachineAway()
    return canUpdate && !away ? update : null
}

const dismissedKey = (workspaceId: number) => `rerun:machine-update-dismissed:${workspaceId}`

// The card's own say: once closed it stays closed for that version, and comes back with the next one.
// It waits for the board's "Your machine is back" to leave, which it would cover.
export function useMachineUpdateCard(): { shown: MachineUpdateState | null; dismiss: () => void } {
    const update = useMachineUpdate()
    const version = useMachineHealthStore(s => s.update?.version ?? null)
    const back = useMachineHealthStore(s => s.back)
    const workspaceId = useSession().workspace?.id
    const [closed, setClosed] = useState<string | null>(null)
    const dismissed = version !== null && workspaceId !== undefined && (closed === version || readLocalValue(dismissedKey(workspaceId)) === version)

    const dismiss = () => {
        if (version === null || workspaceId === undefined) return
        setClosed(version)
        setLocalValue(dismissedKey(workspaceId), version)
    }
    return { shown: dismissed || back ? null : update, dismiss }
}
