'use client'

import type { WelcomeStage } from '@rerun/contracts'
import { useEffect, useState } from 'react'

import { useRestoreStage } from '@/components/machine/useRestoreStage'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { useBoardStore } from '@/stores/board.store'
import { useMachineHealthStore } from '@/stores/machine-health.store'
import { useSession } from '@/supabase/session/SessionProvider'

// The last coworkers wake and the bar fills before the app is handed back.
const READY_MS = 2_200

// Null on a workspace that did not sleep. Following the stage is what wakes one that does.
export function useWelcomeStage(): WelcomeStage | null {
    const { refreshWorkspace } = useSession()
    const { asleep, access } = useWorkspaceAccess()
    const stage = useRestoreStage({ active: asleep, onOver: refreshWorkspace })
    const [welcoming, setWelcoming] = useState(asleep)
    if (asleep && !welcoming) setWelcoming(true)

    useEffect(() => {
        if (asleep || !welcoming) return
        // What the health poll last read of the machine and its coworkers while it was away is over: it
        // would show them greyed out until its next turn.
        useMachineHealthStore.setState({ transition: null, saturated: false })
        const { agents, agentOnlineMap, setAgentOnline } = useBoardStore.getState()
        for (const agent of agents) if (agentOnlineMap[agent.id] === false) setAgentOnline(agent.id, true)
        const timer = setTimeout(() => setWelcoming(false), READY_MS)
        return () => clearTimeout(timer)
    }, [asleep, welcoming])

    if (asleep) return stage
    return welcoming && access === 'live' ? 'ready' : null
}
