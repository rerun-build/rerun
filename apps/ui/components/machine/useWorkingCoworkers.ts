'use client'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useMemo } from 'react'

import { useBoardStore } from '@/stores/board.store'
import { useMachineHealthStore } from '@/stores/machine-health.store'

// Who a restart would cut, by id: the coworkers of the board with a session at work or an engine that
// says so, and the Chief of Staff, whoever it works for.
export function useWorkingCoworkers(): string[] {
    const agents = useBoardStore(s => s.agents)
    const sessions = useBoardStore(s => s.sessions)
    const engineBusy = useBoardStore(s => s.agentEngineBusyMap)
    const foremanWorking = useMachineHealthStore(s => s.foremanWorking)
    return useMemo(() => {
        const busy = new Set(sessions.filter(session => session.status === 'working').map(session => session.agentId))
        const coworkers = agents.filter(agent => busy.has(agent.id) || engineBusy[agent.id]).map(agent => agent.id)
        return foremanWorking ? [FOREMAN_AGENT_ID, ...coworkers] : coworkers
    }, [agents, sessions, engineBusy, foremanWorking])
}
